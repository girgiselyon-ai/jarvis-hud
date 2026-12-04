import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GA_ID,gaAllowed,gaPath,trackPageview} from '../src/lib/analytics.ts';

test('the measurement id is the JARVIS property stream',()=>{
  assert.equal(GA_ID,'G-R2S3BY3P1C');
});

test('hash routes are reported as paths, without the # and without a query string',()=>{
  assert.equal(gaPath('https://jarvis-hud-sigma-hazel.vercel.app/#settings/google'),'/settings/google');
  assert.equal(gaPath('https://x.test/#home'),'/home');
  assert.equal(gaPath('https://x.test/'),'/');
  assert.equal(gaPath('https://x.test/#'),'/');
  assert.equal(gaPath('https://x.test/#work?tab=3'),'/work');
  assert.equal(gaPath(''),'/');
  assert.equal(gaPath('https://x.test/#settings/google'),gaPath('https://other.test/#settings/google'));
});

test('local hosts never report',()=>{
  for(const h of ['localhost','127.0.0.1','0.0.0.0','mac.local',''])assert.equal(gaAllowed(h),false,h);
  assert.equal(gaAllowed('jarvis-hud-sigma-hazel.vercel.app'),true);
});

test('a page_view is sent with the route path, and nothing is sent when the tag is missing',()=>{
  const calls:unknown[][]=[];
  trackPageview('https://x.test/#library',(...a)=>{calls.push(a);});
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],'event');
  assert.equal(calls[0][1],'page_view');
  const p=calls[0][2] as {page_path:string;page_location:string};
  assert.equal(p.page_path,'/library');
  assert.ok(p.page_location.endsWith('/library'),p.page_location);
  trackPageview('https://x.test/#library',undefined);
  assert.equal(calls.length,1);
});
