import { chromium } from '/home/opx/code/apps/repomind/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
assert.equal(process.env.PRAMANA_SMOKE_DISPOSABLE, '1', 'Use only a disposable seeded backend.');
const browser=await chromium.launch({executablePath:'/home/opx/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome',headless:true,args:['--no-sandbox']});
const context=await browser.newContext();
const page=await context.newPage();
const errors=[];page.on('pageerror',e=>errors.push(String(e)));
const base=process.env.PRAMANA_SMOKE_URL ?? 'http://127.0.0.1:4192';
const login=await (await context.request.post(base+'/api/auth/login',{data:{username:'r.deshmukh',password:'pramana'}})).json();
assert.ok(login.token);
await page.goto(base);await page.evaluate(token=>localStorage.setItem('pramana.token',token),login.token);
const routes=['/search','/audit','/ledger','/policy','/compliance','/women-safety','/verify','/citizen','/accessibility'];
for(const width of [1440,390,320]){
 await page.setViewportSize({width,height:1000});
 for(const route of routes){
  await page.goto(base+route);await page.waitForTimeout(350);
  await page.waitForSelector('.secondary-workspace');
  const report=await page.evaluate(()=>{
   const root=document.querySelector('.secondary-workspace');
   return {heading:root.querySelector('h1')?.textContent,workspaceWidth:root.getBoundingClientRect().width,viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,overflow:[...root.querySelectorAll('*')].filter(el=>{const r=el.getBoundingClientRect();return r.right>innerWidth+2 && !el.closest('.table-wrap');}).map(el=>el.tagName+'.'+el.className).slice(0,6)};
  });
  console.log(width,route,JSON.stringify(report));
  assert.equal(report.overflow.length,0,'Workspace overflow: '+route);
  await page.screenshot({path:new URL(`./screenshots/nyaya-${route.slice(1)}-${width}.png`,import.meta.url).pathname,fullPage:true});
 }
}
await page.setViewportSize({width:1100,height:1000});
await page.goto(base+'/search');await page.getByRole('button',{name:'witness saw a maroon vehicle near the school',exact:true}).click();await page.waitForTimeout(300);
assert.ok(await page.locator('a[href^="/documents/"]').count());
await page.getByRole('button',{name:'Run analysis',exact:true}).click();await page.waitForTimeout(250);
await page.goto(base+'/policy');await page.getByRole('button',{name:'Evaluate',exact:true}).click();await page.waitForTimeout(250);await page.getByText('Evaluation trace',{exact:true}).waitFor();
await page.goto(base+'/verify');
await page.getByRole('button',{name:'Choose a file to verify',exact:true}).focus();
const chooserReady=page.waitForEvent('filechooser');
await page.keyboard.press('Space');
const chooser=await chooserReady;
await chooser.setFiles({name:'synthetic.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic NyayaVault smoke file')});
await page.getByText('NOT FOUND - no validated anchor found',{exact:true}).waitFor();
await page.getByRole('textbox',{name:'SHA-256 fingerprint',exact:true}).fill('bad');await page.getByRole('button',{name:'Check',exact:true}).click();
await page.getByText('Enter a valid 64-character SHA-256 fingerprint.',{exact:true}).waitFor();
await page.goto(base+'/citizen');await page.getByRole('button',{name:'Request verification code',exact:true}).click();await page.getByRole('button',{name:'Check status',exact:true}).click();await page.getByText('Current stage',{exact:true}).waitFor();
// An investigator's initial audit view is deliberately scoped. Also exercise oversight.
const security=await (await context.request.post(base+'/api/auth/login',{data:{username:'d.security',password:'pramana'}})).json();
assert.ok(security.token);
await page.evaluate(token=>localStorage.setItem('pramana.token',token),security.token);
for(const width of [1440,390]) {
 await page.setViewportSize({width,height:1000});
 await page.goto(base+'/audit');
 await page.getByRole('heading',{name:'A record of every interaction.',exact:true}).waitFor();
 const region=page.getByRole('region',{name:'Audit events',exact:true});
 await region.waitFor();
 await region.focus();
 assert.equal(await region.evaluate(el=>document.activeElement===el),true);
 if(width===390) {
  assert.ok(await region.evaluate(el=>el.scrollWidth>el.clientWidth));
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
  assert.ok(await region.evaluate(el=>el.scrollLeft>0),'Table scrolls with the keyboard');
 }
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:new URL(`./screenshots/nyaya-audit-oversight-${width}.png`,import.meta.url).pathname,fullPage:false});
}
await page.getByRole('button',{name:'Seal batch now',exact:true}).click();
const proof=page.getByRole('button',{name:'proof',exact:true}).and(page.locator('button:not([disabled])')).first();
await proof.click();
await page.getByText('Proof reconstructs the anchored root',{exact:true}).waitFor();
await page.screenshot({path:new URL('./screenshots/nyaya-audit-proof-390.png',import.meta.url).pathname,fullPage:false});
await page.keyboard.press('Escape');
await page.getByText('Proof reconstructs the anchored root',{exact:true}).waitFor({state:'hidden'});
assert.deepEqual(errors,[]);
await page.goto(new URL('../docs/architecture.svg',import.meta.url).href);
await page.setViewportSize({width:1480,height:1000});await page.screenshot({path:new URL('../docs/architecture.png',import.meta.url).pathname});
console.log('All secondary workspace smoke checks passed.');await browser.close();
