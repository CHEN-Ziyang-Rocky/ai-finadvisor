// Run from the repo root with Playwright, Chrome, its video encoder and FFmpeg.
// Only local demo traffic is permitted. --preview writes stills to a new temp directory.
const {chromium}=require('playwright');
const {execFileSync}=require('node:child_process');
const {mkdtempSync,mkdirSync,renameSync,rmSync}=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const assert=require('node:assert/strict');

const origin='http://127.0.0.1:5179';
const dir=mkdtempSync(join(tmpdir(),'finadvisor-film-'));
const preview=process.argv.includes('--preview');
const size={width:1600,height:900};
const output=join(__dirname,'../../docs/demo-screenshots');
const encoder=process.env.FFMPEG_PATH||'ffmpeg';

async function record(){
    const chrome=await chromium.launch({channel:'chrome'});
    const ctx=await chrome.newContext({viewport:size,serviceWorkers:'block',locale:'en-US',
        ...(!preview&&{recordVideo:{dir,size}})});
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const page=await ctx.newPage();
    page.setDefaultTimeout(18000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
    const first=selector=>page.locator(selector).first();
    const wait=ms=>page.waitForTimeout(preview?Math.min(ms,180):ms);
    const api=path=>page.waitForResponse(r=>new URL(r.url()).pathname==='/api/demo/'+path);
    const notes=async(number,title,copy)=>{
        console.log(number,title,copy);
        await page.evaluate(({number,title,copy})=>{
            let bar=document.getElementById('movie-note');
            if (!bar){
                bar=document.createElement('div');
                bar.id='movie-note';
                bar.setAttribute('aria-hidden','true');
                bar.style.cssText='position:fixed;inset:auto 0 0 0;height:94px;z-index:2147483646;background:#0c2531;color:white;padding:0 48px;display:flex;align-items:center;gap:30px;pointer-events:none;font:500 23px/1.28 Arial;box-shadow:0 -6px 16px #142e4022';
                bar.innerHTML='<strong style="display:flex;gap:16px;align-items:center;font:700 15px Arial;letter-spacing:1.6px;min-width:267px;color:#80e1d2"><b style="letter-spacing:0;font:700 19px Arial;border-radius:50%;padding:10px;background:#19404c;color:#fff"></b><span></span></strong><div style="border-left:1px solid #47616c;padding-left:28px"></div><i style="position:absolute;left:0;top:0;height:4px;background:#53d2bc;transition:width .48s ease"></i>';
                document.body.appendChild(bar);
            }
            bar.querySelector('b').textContent=String(number).padStart(2,'0');
            bar.querySelector('span').textContent=title.toUpperCase();
            bar.querySelector('i').style.width=(number/6*100)+'%';
            bar.querySelector('div').textContent=copy;
        },{number,title,copy});
    };
    const scroll=async(locator,top=160)=>{
        await locator.first().evaluate((el,{top,preview})=>{
            const rect=el.getBoundingClientRect();
            const destination=rect.top-top;
            if(Math.abs(destination)>12)window.scrollBy({top:destination,behavior:preview?'instant':'smooth'});
        },{top,preview});
        await wait(950);
    };
    const click=async locator=>{
        await locator.waitFor();
        const box=await locator.boundingBox();
        if(box.y<130 || box.y+box.height>779)await scroll(locator,445);
        await locator.hover();
        await locator.evaluate(el=>{
            const r=el.getBoundingClientRect();
            const halo=document.createElement('i');
            halo.setAttribute('aria-hidden','true');
            halo.style.cssText='position:fixed;pointer-events:none;z-index:2147483645;box-sizing:border-box;border:3px solid #ed9f3f;border-radius:13px;box-shadow:0 0 0 4px #ffbc641f';
            for(const [name,val] of Object.entries({left:r.left-6,top:r.top-6,width:r.width+12,height:r.height+12}))halo.style[name]=val+'px';
            document.body.appendChild(halo);
            halo.animate([{opacity:0,transform:'scale(1.12)'},{opacity:1,transform:'scale(1)',offset:.37},{opacity:1,offset:.76},{opacity:0}],{duration:800});
            setTimeout(()=>halo.remove(),800);
        });
        await wait(720);
        await locator.click();
        await page.mouse.move(88,773);
    };
    let shot=0;
    async function pause(ms){
        await wait(ms);
        if(preview)await page.screenshot({path:join(dir,String(++shot).padStart(2,'0')+'.png')});
    }
    console.log(dir);
    try{
        await page.goto(origin+'/demo');
        await page.getByRole('link',{name:/View sample report/}).waitFor();
        await notes(1,'Portfolio research','How much risk is hiding in a seven-stock portfolio?');
        await pause(3700);
        await click(page.getByRole('link',{name:/View sample report/}));
        await button('Compare a 35% cap').waitFor();
        await notes(2,'Risk check','Apple and Alphabet account for more than two thirds of the sample portfolio.');
        await pause(4500);
        await click(button('Explain my risk'));
        await page.getByText('Where does the risk come from?').waitFor();
        await scroll(first('.health-explanation'),175);
        await notes(2,'Risk check','Compare each stock’s weight with its share of estimated portfolio variance.');
        await pause(5100);
        await scroll(first('.risk-check h2'),205);
        await click(button('Stress test a stock'));
        assert.match(await first('.shock-box').innerText(),/-8.27%/);
        await scroll(first('.risk-check h2'),175);
        await notes(3,'Stock shock','If Apple falls 20% and other prices stay flat, this portfolio falls about 8.27%.');
        await pause(4900);
        await notes(4,'Strategy trial','Try a 35% holding cap. The saved allocation stays unchanged.');
        await pause(1800);
        const trial=api('allocate/preview');
        await click(button('Compare a 35% cap'));
        assert.equal((await trial).status(),200);
        await button('Simulate both').waitFor();
        await wait(600);
        await scroll(first('.trial-metrics'),165);
        await notes(4,'Strategy trial','Over the same 24 months, the trial had a smaller drawdown and slightly lower growth.');
        await pause(6600);
        await click(button('Simulate both'));
        await button('Simulate both portfolios').waitFor();
        await scroll(first('.quick-inputs'),385);
        await notes(5,'Monte Carlo','Run both portfolios over ten years using the same 500 simulated market paths.');
        await pause(4200);
        const simulation=api('simulator');
        await click(button('Simulate both portfolios'));
        const response=await simulation;
        assert.equal(response.status(),200);
        const result=await response.json();
        assert.equal(result.calculation.inputs.portfolios.length,2);
        assert.equal(Object.keys(result.scenarios).length,3);
        await page.getByRole('region',{name:'Portfolio research summary'}).first().waitFor();
        await scroll(first('.simulation-report'),140);
        await notes(5,'Monte Carlo','The calculation record preserves the target, inflation rate, data window and random seed.');
        await pause(4200);
        await scroll(page.getByText('Mean sensitivity comparison',{exact:true}),162);
        await notes(5,'Monte Carlo','Compare the share of paths that hit the goal with those that suffer a 30% drawdown.');
        await pause(6200);
        await scroll(first('.simulation-report .recharts-wrapper'),200);
        await notes(5,'Monte Carlo','The range of outcomes depends on the assumptions and the historical sample.');
        await pause(4100);
        await click(page.getByText('Research Assistant',{exact:true}).first());
        await button(/How concentrated is my portfolio/).waitFor();
        await notes(6,'Evidence','The guest assistant uses local calculations and a library of public filings.');
        await pause(2800);
        const study=api('assistant/run');
        await click(button(/How concentrated is my portfolio/));
        assert.equal((await study).status(),200);
        await first('#quick-result h2, #quick-result h3').waitFor();
        await scroll(first('#quick-result'),165);
        await notes(6,'Evidence','Follow the saved calculation to see where each portfolio figure comes from.');
        await pause(4800);
        await scroll(first('.assistant-intro'),161);
        const filing=api('assistant/documents');
        await click(button(/What was Apple/));
        const source=(await (await filing).json()).evidence[0];
        assert.equal(new URL(source.url).hostname,'www.sec.gov');
        const link=first('#quick-result a[href*="sec.gov"]');
        await link.waitFor();
        await scroll(first('.assistant-report-bar'),169);
        await link.hover();
        await notes(6,'Evidence','Check the reported revenue against Apple’s original SEC filing.');
        await pause(4400);
        await notes(6,'Rocky Finance','Explore the public demo at finance.imrocky.com/demo');
        await pause(3150);
        assert.deepEqual(errors,[]);
    }catch(error){
        await page.screenshot({path:join(dir,'failed.png')}).catch(()=>{});
        throw error;
    }finally{
        await ctx.close();
        await chrome.close();
    }
    if(preview)return;
    mkdirSync(output,{recursive:true});
    const tmp=join(dir,'demo.mp4');
    const movie=await page.video().path();
    const inputInfo=require('node:child_process').spawnSync(encoder,['-hide_banner','-i',movie],{encoding:'utf8'});
    const duration=/Duration: (\d+):(\d+):(\d+\.\d+)/.exec(inputInfo.stderr);
    assert(duration,'FFmpeg could not read the recording duration');
    const total=Number(duration[1])*3600+Number(duration[2])*60+Number(duration[3]);
    assert(total>=60 && total<=100,'Unexpected video length: '+total);
    console.log('Recorded',total,'seconds');
    execFileSync(encoder,['-loglevel','error','-y','-i',movie,'-an','-c:v','libx264','-preset','fast',
        '-crf','17','-pix_fmt','yuv420p','-movflags','+faststart','-vf',`fade=in:0:10,fade=out:st=${total-.55}:d=0.5`,tmp],{stdio:'inherit'});
    const final=join(output,'FinAdvisor-demo.mp4');
    renameSync(tmp,final);
    rmSync(dir,{recursive:true,force:true});
    console.log(final);
}
record().catch(e=>{console.error(e);process.exitCode=1;});
