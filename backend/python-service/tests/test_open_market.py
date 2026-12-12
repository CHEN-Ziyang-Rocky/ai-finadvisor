from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import json
import zipfile
import numpy as np
import pandas as pd
import open_market as market
from download_market_history import refresh_automatic_history
from market_data import load_market

LICENSE = {'id':6459880, 'ref':market.REF, 'licenseName':'CC0: Public Domain',
           'isPrivate':False, 'currentVersionNumber':685}


class OpenMarketChecks(TestCase):
    def test_calendar_waits_for_completed_friday(self):
        self.assertEqual(market.cutoffs(date(2026,12,11))[2],date(2026,12,4))
        self.assertEqual(market.cutoffs(date(2026,12,12))[2],date(2026,12,11))
        self.assertEqual(market.cutoffs(date(2026,12,26))[2],date(2026,12,24))
        self.assertEqual(market.cutoffs(date(2026,7,4))[2],date(2026,7,2))
        self.assertEqual(market.cutoffs(date(2027,3,27))[2],date(2027,3,25))
        self.assertEqual(market.cutoffs(date(2026,12,1))[2],date(2026,11,30))
        self.assertEqual(market.session_on_or_before(date(2027,12,31)),date(2027,12,31))

    def test_only_exact_public_dataset_and_license(self):
        self.assertEqual(market.validate_license(LICENSE),685)
        for field,value in [('id',15),('ref','unrelated'),('isPrivate',True),('currentVersionNumber',None),
                            ('licenseName','Other'),('licenseName','CC BY-NC')]:
            with self.subTest(field=field),self.assertRaises(ValueError):
                market.validate_license({**LICENSE,field:value})

    def test_changed_license_stops_before_downloading_prices(self):
        with TemporaryDirectory() as d, patch.object(market,'fetch') as fetch:
            fetch.side_effect = lambda url,limit,output: output.write(json.dumps({**LICENSE,'isPrivate':True}).encode())
            with self.assertRaises(ValueError):
                market.download(Path(d)/'test.zip')
            self.assertEqual(fetch.call_count,1)

    def test_reject_other_files_and_duplicate_columns(self):
        with TemporaryDirectory() as d:
            p=Path(d)/'archive.zip'
            for name in ('other.csv','SnP_daily_update.csv'):
                rows='Price,Close,Close\nTicker,AAPL,AAPL\nDate,,\n'
                with zipfile.ZipFile(p,'w') as z:
                    z.writestr(name,rows)
                with self.assertRaises(ValueError):
                    market.read_prices(p,{**LICENSE,'totalBytes':len(rows)},date(2026,12,11))

    def test_original_ticker_keeps_identity_and_duplicate_mapping_is_rejected(self):
        df=pd.DataFrame({'BNY':[1]})
        self.assertEqual(market.remap({'Close':df},['BK']),{'BK':'BNY'})
        with self.assertRaises(ValueError):
            market.remap({'Close':pd.DataFrame({'BK':[1],'BNY':[2]})},['BK'])

    def test_return_check_detects_recycled_ticker_and_missing_session(self):
        rng=np.random.default_rng(4)
        cols=sorted(market.CORE)+['T'+str(i) for i in range(450)]
        frame=pd.DataFrame(np.exp(rng.normal(0,.01,(100,len(cols))).cumsum(axis=0)),columns=cols)
        self.assertEqual(market.verify_overlap(frame*2,frame,[])['count'],len(cols))
        for f in (frame.assign(AAPL=frame.MSFT),frame.drop(columns=cols[-50:]),frame.drop(columns='META')):
            with self.assertRaises(ValueError):
                market.verify_overlap(f,frame,[])
        missing=frame.copy()
        missing.loc[99,'AAPL']=np.nan
        with self.assertRaises(ValueError):
            market.verify_overlap(missing,frame,[])

    def test_monthly_loader_does_not_fill_missing_tickers(self):
        with TemporaryDirectory() as d:
            p=Path(d)/'data.csv'
            frames={k:pd.DataFrame({'AB':[10]*22}, index=pd.bdate_range('2025-01-02',periods=22)) for k in market.FIELDS}
            market.write_csv(frames,['AB','DEPARTED'],{'AB':'Tech'},p)
            prices,industry=load_market(p)
            self.assertTrue(prices.DEPARTED.isna().all())
            self.assertEqual(industry['DEPARTED'],'Unknown')

    def test_reentry_uses_existing_week_and_skips_network(self):
        with TemporaryDirectory() as d:
            root=Path(d)
            meta={'csv_sha256':'test','kaggle_ref':market.REF,'license':'CC0: Public Domain',
                  'requested_through':'2026-12-11','model_through':'2026-11-30','source_as_of':'2026-12-11'}
            base=root/'stock_data_with_sector.csv'
            Path(str(base)+'.metadata.json').write_text(json.dumps(meta))
            with patch.object(market,'download') as download:
                self.assertEqual(market.run(True,base,root,date(2026,12,14))['state'],'current')
                download.assert_not_called()
            with patch('download_market_history.HERE',root),patch('download_market_history.DATA',root), \
                    patch.object(market,'run',return_value={'state':'current'}) as call:
                self.assertEqual(refresh_automatic_history(True),'current')
                call.assert_called_once_with(True,base,root)

    def test_late_archive_keeps_last_success_and_retries(self):
        with TemporaryDirectory() as d:
            root=Path(d)
            base=root/'original.csv'
            base.write_text('keep')
            meta={'csv_sha256':'test','requested_through':'2026-12-04','kaggle_ref':market.REF,
                  'license':'CC0: Public Domain','model_through':'2026-11-30','source_as_of':'2026-12-04'}
            Path(str(base)+'.metadata.json').write_text(json.dumps(meta))
            status=root/'update-status.json'
            status.write_text(json.dumps({'last_success':'previous'}))
            with patch.object(market,'download',side_effect=ValueError('late release')) as fetch, \
                    patch.object(market,'activate_csv') as publish:
                for day in (12,13):
                    with self.assertRaises(ValueError):
                        market.run(True,base,root,date(2026,12,day))
                self.assertEqual(fetch.call_count,2)
                publish.assert_not_called()
            self.assertEqual(base.read_text(),'keep')
            self.assertEqual(json.loads(status.read_text())['last_success'],'previous')
            self.assertEqual(json.loads(status.read_text())['state'],'failed')

    def test_legacy_backup_is_preserved_and_open_snapshots_rotate(self):
        from download_market_history import activate_csv
        now=pd.Timestamp.now(tz=market.NY).tz_localize(None).normalize()
        prices=pd.DataFrame({'A':[1]},index=[now.replace(day=1)-pd.Timedelta(days=1)])
        with TemporaryDirectory() as d,patch('download_market_history.DATA',Path(d)/'data'), \
                patch('download_market_history.universe',return_value=(['A'],{})), \
                patch('market_data.load_market',return_value=(prices,{})), \
                patch('market_data.catalog',return_value=[{'eligible':True}]):
            root=Path(d)
            old,new=root/'active.csv',root/'candidate.csv'
            old.write_text('old')
            Path(str(old)+'.metadata.json').write_text('{}')
            for i in range(7):
                new.write_text(str(i))
                Path(str(new)+'.metadata.json').write_text(json.dumps({'csv_sha256':'hash',
                    'kaggle_ref':market.REF,'requested_through':str(date(2026,10,2)+i*7*market.DAY)}))
                result=activate_csv(new,old,restart=False,weekly=True)
                if i==0:
                    first=Path(result['backup'])
            self.assertEqual((first/'active.csv').read_text(),'old')
            self.assertEqual(len(list((root/'data/open-rollback').iterdir())),4)
            self.assertEqual((Path(result['backup'])/'active.csv').read_text(),'5')
