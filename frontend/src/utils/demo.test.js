import axios from 'axios';
import {clearGuest,demoToken,ensureWorkspace,signedIn} from './demo';
import {readDraft,storeDraft} from './draft';
import {getValidClaims} from './auth';
jest.mock('axios',()=>({post:jest.fn()}));
jest.mock('./auth',()=>({getValidClaims:jest.fn()}));
beforeEach(()=>{
  clearGuest();
  jest.resetAllMocks();
  if(!window.crypto?.getRandomValues)Object.defineProperty(window,'crypto',{value:require('crypto').webcrypto,configurable:true});
});
test('account skips temporary sessions and cannot inherit another draft',async()=>{
  getValidClaims.mockReturnValue({id:1});
  await ensureWorkspace();
  expect(axios.post).not.toHaveBeenCalled();
  const id=storeDraft('report');
  expect(readDraft(id)).toBe('report');
  getValidClaims.mockReturnValue({id:2});
  expect(readDraft(id)).toBeNull();
});
test('parallel guest entry shares one request and login discards the draft',async()=>{
  axios.post.mockResolvedValue({data:{token:'guest'}});
  await Promise.all([ensureWorkspace(),ensureWorkspace()]);
  expect(axios.post).toHaveBeenCalledTimes(1);
  const id=storeDraft('weights');
  expect(readDraft(id)).toBe('weights');
  getValidClaims.mockReturnValue({id:1});
  expect(signedIn()).toBe(false);
  clearGuest();
  expect(signedIn()).toBe(true);
  expect(readDraft(id)).toBeNull();
});
test('late guest response cannot restore a cleared session',async()=>{
  axios.post.mockResolvedValue({data:{token:'expired'}});
  const pending=ensureWorkspace();
  clearGuest();
  await pending;
  expect(demoToken()).toBeNull();
});
