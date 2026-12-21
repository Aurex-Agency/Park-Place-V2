import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require = createRequire(import.meta.url);
function modules(fetchImpl = async () => new Response('{}', {status:200}), env = {}) {
  const cache = new Map();
  function load(file) {
    const absolute = path.resolve(file);
    if (cache.has(absolute)) return cache.get(absolute);
    const exports = {}; cache.set(absolute, exports);
    const code = ts.transpileModule(readFileSync(absolute, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
    vm.runInNewContext(code, {exports, process:{env}, Date, Intl, URL, AbortSignal, Buffer, Response, setTimeout, fetch:fetchImpl, console, require(name) {
      if (!name.startsWith('@/')) return require(name);
      const base=path.resolve('src',name.slice(2));
      return load(base+(existsSync(base+'.ts')?'.ts':'.tsx'));
    }}, {filename:absolute});
    return exports;
  }
  return load;
}
const load = modules();
const { officeStatus, webhookPayload } = load('src/lib/ghl.ts');
const { parseSubmission } = load('src/lib/forms.ts');
const base = {kind:'contact',name:'Example Patient',email:'patient@example.com',phone:'(662) 555-0100',message:'Please call me.',smsConsentVersion:'2026-10-19'};
function submission(extra={}) {const result=parseSubmission({...base,...extra});assert.equal(result.ok,true);return result.data;}
test('Central office hours including exact boundaries, Fridays, weekends and DST',()=>{
  for(const [instant,expected] of [
    ['2026-10-22T13:59:59Z','closed'],['2026-10-22T14:00:00Z','open'],
    ['2026-10-22T21:59:59Z','open'],['2026-10-22T22:00:00Z','closed'],
    ['2026-10-23T15:00:00Z','closed'],['2026-10-24T15:00:00Z','closed'],
    ['2026-10-25T15:00:00Z','closed'],['2026-10-26T14:00:00Z','open'],
    ['2026-11-02T14:59:59Z','closed'],['2026-11-02T15:00:00Z','open'],
    ['2026-11-02T23:00:00Z','closed'],['2026-10-23T05:00:00Z','closed'],
  ]) assert.equal(officeStatus(new Date(instant)),expected,instant);
});
test('all four consent combinations forward contact and appointment submissions as separate values',async()=>{
  const calls=[];
  const {sendToGhl}=modules(async(url,opts)=>{calls.push({url:String(url),body:JSON.parse(opts.body)});return new Response('{}');},{GHL_CONTACT_WEBHOOK_URL:'https://services.leadconnectorhq.com/contact',GHL_APPOINTMENT_WEBHOOK_URL:'https://services.leadconnectorhq.com/appointment'})('src/lib/ghl.ts');
  for(const kind of ['contact','appointment']) for(const info of [false,true]) for(const marketing of [false,true]) {
    const data=submission({kind,smsInformational:info,smsMarketing:marketing,date:'2026-10-26',time:'Morning',newPatient:'Yes',reason:'Routine checkup',notes:'Please call after lunch.'});
    assert.equal((await sendToGhl(data,'test-id')).ok,true);
    const sent=calls.at(-1);
    // One intake path: every form posts to the same webhook.
    assert.equal(sent.url,'https://services.leadconnectorhq.com/appointment');
    assert.equal(sent.body.form_source,kind);
    assert.equal(sent.body.phone,'+16625550100');
    assert.equal(sent.body.sms_informational_consent,info?'yes':'no');
    assert.equal(sent.body.sms_marketing_consent,marketing?'yes':'no');
    assert.equal(sent.body.consent_version,'2026-10-19');
    assert.equal(sent.body.consent_source,kind==='contact'?'/contact-us':'/book-an-appointment');
    assert.match(sent.body.consent_recorded_at,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(sent.body.consent_recorded_at,sent.body.submitted_at);
    assert.ok(sent.body.submission_summary.includes(info?'SMS informational consent: Yes':'SMS informational consent: Not granted'));
  }
  assert.equal(calls.length,8);
});
test('contact without a phone still reaches GHL without granting SMS consent',()=>{
  const payload=webhookPayload(submission({phone:''}),'no-phone');
  assert.equal(payload.phone,undefined);assert.equal(payload.email,'patient@example.com');assert.equal(payload.sms_informational_consent,'no');
});
// What a person writes about their teeth is health information. It goes to the
// front desk by email and must never reach the CRM, in any field.
test('nothing a visitor wrote about their visit reaches GHL from any form',()=>{
  const secrets=['MSG-SECRET','SUBJECT-SECRET','REASON-SECRET','NOTES-SECRET'];
  const forms=[
    submission({message:'MSG-SECRET my tooth hurts',subject:'SUBJECT-SECRET'}),
    submission({kind:'appointment',date:'2026-10-26',time:'Morning',newPatient:'Yes',reason:'REASON-SECRET',notes:'NOTES-SECRET'}),
    submission({kind:'campaign',campaign:'emergency',email:'',answers:{problem:'Swelling or abscess',reachTime:'This afternoon'}}),
    submission({kind:'campaign',campaign:'implants',answers:{situation:'Missing several teeth',contactPreference:'Text me'}}),
    submission({kind:'campaign',campaign:'same-day-crowns',answers:{inPain:'Yes',contactPreference:'Call me'}}),
    submission({kind:'campaign',campaign:'smile-makeover',answers:{interest:'Veneers',contactPreference:'Call me'}}),
    submission({kind:'campaign',campaign:'new-patient-offer',answers:{visitFor:'Child only',bestTime:'Morning',contactPreference:'Call me'}}),
  ];
  assert.equal(forms.length,7);
  const clinical=[...secrets,'Swelling or abscess','What is happening','Missing several teeth','Which best describes you','Are you in pain','Veneers','most interested in','Child only','Who is this visit for','Routine checkup','Reason for visit','Preferred date','New patient:'];
  for(const data of forms){
    const sent=JSON.stringify(webhookPayload(data,'id'));
    for(const text of clinical) assert.ok(!sent.includes(text),`${data.kind} ${data.campaign??''} leaked: ${text}`);
  }
  // How to reach someone is not clinical, and the front desk needs it.
  assert.equal(webhookPayload(forms[2],'id').reach_time,'This afternoon');
  assert.equal(webhookPayload(forms[3],'id').contact_preference,'Text me');
  assert.equal(webhookPayload(forms[0],'id').contact_preference,undefined);
});
test('the payload is a fixed list of fields, so a new form field cannot reach GHL by accident',()=>{
  const allowed=new Set(['first_name','last_name','email','phone','form_source','form_page','campaign_page','landing_page','ad_platform','attribution_source','submission_id','submitted_at','office_status','office_timezone','sms_informational_consent','sms_marketing_consent','consent_version','consent_source','consent_recorded_at','submission_summary','contact_preference','reach_time']);
  const params=['gclid','gbraid','wbraid','fbclid','utm_source','utm_medium','utm_campaign','utm_term','utm_content','campaign_id','adgroup_id','adset_id','ad_id'];
  for(const key of params){allowed.add(key);allowed.add('reporting_'+key);}
  const everything=Object.fromEntries(params.map(key=>[key,'x1']));
  for(const data of [submission({attribution:everything,smsInformational:true,smsMarketing:true}),submission({kind:'campaign',campaign:'emergency',answers:{problem:'Severe toothache',reachTime:'This morning'},attribution:everything})])
    for(const key of Object.keys(webhookPayload(data,'id'))) assert.ok(allowed.has(key),`unexpected field sent to GHL: ${key}`);
});
test('reporting distinguishes untagged enquiries and never reuses missing campaign values',()=>{
  const untagged=webhookPayload(submission(),'untagged');
  assert.equal(untagged.attribution_source,'website_unattributed');
  assert.equal(untagged.ad_platform,'none');
  assert.equal(untagged.landing_page,'/contact-us');
  for(const key of ['utm_source','utm_medium','utm_campaign','utm_term','utm_content','campaign_id','adgroup_id','adset_id','ad_id','gclid','gbraid','wbraid','fbclid']){
    assert.equal(untagged['reporting_'+key],'not_provided');
    assert.equal(key in untagged,false,`${key} must be absent, never a placeholder, so it cannot be mistaken for a click ID`);
  }
  const tagged=webhookPayload(submission({attribution:{utm_source:'google',utm_medium:'cpc',campaign_id:'24475705847',gbraid:'qa-braid',landing_page:'/implants'}}),'tagged');
  assert.equal(tagged.attribution_source,'google');
  assert.equal(tagged.ad_platform,'google');
  assert.equal(tagged.reporting_campaign_id,'24475705847');
  assert.equal(tagged.reporting_gbraid,'qa-braid');
  assert.equal(tagged.gbraid,'qa-braid');
  assert.equal(tagged.reporting_gclid,'not_provided');
  assert.equal(tagged.landing_page,'/implants');
  assert.equal(tagged.form_page,'/contact-us');
});
test('Meta clicks are recognised with their click ID, campaign, ad set and ad',()=>{
  const meta=webhookPayload(submission({attribution:{fbclid:'IwAR0-meta_click',utm_source:'facebook',utm_medium:'paid_social',utm_campaign:'PPD | Implants',utm_term:'Booneville 35+',utm_content:'Video 1',campaign_id:'120210000000000001',adset_id:'120210000000000002',ad_id:'120210000000000003'}}),'meta');
  assert.equal(meta.ad_platform,'meta');
  assert.equal(meta.attribution_source,'facebook');
  assert.equal(meta.fbclid,'IwAR0-meta_click');
  assert.equal(meta.reporting_fbclid,'IwAR0-meta_click');
  assert.equal(meta.reporting_utm_campaign,'PPD | Implants');
  assert.equal(meta.reporting_utm_term,'Booneville 35+');
  assert.equal(meta.reporting_adset_id,'120210000000000002');
  assert.equal(meta.reporting_ad_id,'120210000000000003');
  assert.equal(webhookPayload(submission({attribution:{fbclid:'only-click'}}),'m').attribution_source,'facebook');
  assert.equal(webhookPayload(submission({attribution:{utm_source:'newsletter'}}),'o').ad_platform,'other');
});
test('all five landing pages reach GHL through appointment intake with their source',async()=>{
  const calls=[];
  const {sendToGhl}=modules(async(url,opts)=>{calls.push({url:String(url),body:JSON.parse(opts.body)});return new Response('{}');},{GHL_APPOINTMENT_WEBHOOK_URL:'https://services.leadconnectorhq.com/appointment'})('src/lib/ghl.ts');
  const pages={implants:{situation:'Not sure yet',contactPreference:'Call me'},emergency:{problem:'Something else',reachTime:'As soon as you can'},'same-day-crowns':{inPain:'No',contactPreference:'Call me'},'smile-makeover':{interest:'Not sure',contactPreference:'Call me'},'new-patient-offer':{visitFor:'Just me',bestTime:'Either',contactPreference:'Call me'}};
  for(const [campaign,answers] of Object.entries(pages)){
    const data=submission({kind:'campaign',campaign,answers,attribution:{gclid:'abc-123',utm_campaign:'ppd_core',landing_page:'/'+campaign,email:'secret@example.com'}});
    assert.equal((await sendToGhl(data,'campaign-id')).ok,true);
    const sent=calls.at(-1);
    assert.equal(sent.url,'https://services.leadconnectorhq.com/appointment');
    assert.equal(sent.body.form_source,'campaign');
    assert.equal(sent.body.campaign_page,campaign);
    assert.equal(sent.body.form_page,'/'+campaign);
    assert.equal(sent.body.landing_page,'/'+campaign);
    assert.equal(sent.body.gclid,'abc-123');
    assert.equal(sent.body.ad_platform,'google');
    assert.ok(sent.body.submission_summary.includes('Ad attribution utm_campaign: ppd_core'));
    assert.ok(sent.body.submission_summary.includes('Ad attribution gclid: abc-123'));
    assert.ok(sent.body.submission_summary.includes('Landing page: /'+campaign));
    assert.ok(!JSON.stringify(sent.body).includes('secret@example.com'));
  }
  assert.equal(calls.length,5);
  // The emergency page asks to be telephoned, so it may arrive with no email.
  const noEmail=submission({kind:'campaign',campaign:'emergency',email:'',answers:pages.emergency});
  assert.equal((await sendToGhl(noEmail,'no-email')).ok,true);
  assert.equal(calls.at(-1).body.email,'');
});
test('missing config, wrong host, network and non-2xx errors are observable without throwing',async()=>{
  const data=submission();
  assert.equal((await modules()('src/lib/ghl.ts').sendToGhl(data,'id')).ok,false);
  assert.equal((await modules(()=>{throw Error('must not send');},{GHL_APPOINTMENT_WEBHOOK_URL:'https://example.com'})('src/lib/ghl.ts').sendToGhl(data,'id')).ok,false);
  // The old contact webhook on its own is no longer enough to send anything.
  assert.equal((await modules(()=>{throw Error('must not send');},{GHL_CONTACT_WEBHOOK_URL:'https://services.leadconnectorhq.com/contact'})('src/lib/ghl.ts').sendToGhl(data,'id')).ok,false);
  for(const fetchImpl of [async()=>new Response('',{status:500}),async()=>{throw Error('timeout');}]) {
    assert.equal((await modules(fetchImpl,{GHL_APPOINTMENT_WEBHOOK_URL:'https://services.leadconnectorhq.com/appointment'})('src/lib/ghl.ts').sendToGhl(data,'id')).ok,false);
  }
});
test('displayed and structured office hours agree',()=>{
  const {practice}=load('src/lib/content.ts');
  assert.equal(practice.hours,'Monday to Thursday, 9:00 AM to 5:00 PM');
  assert.equal(practice.hoursNote,'Closed Friday, Saturday and Sunday');
  const schema=readFileSync('src/lib/schema.ts','utf8');
  assert.match(schema,/dayOfWeek: \["Monday", "Tuesday", "Wednesday", "Thursday"\]/);
  assert.match(schema,/opens: "09:00"/);
});

function intake(failures = {}) {
  const calls = [];
  const load = modules(async (url, options) => {
    const key = options.headers['Idempotency-Key'];
    const step = String(url).includes('leadconnectorhq.com') ? 'ghl' : key.split('/')[0];
    calls.push({ step, key, body: JSON.parse(options.body) });
    const status = failures[step]?.shift() ?? 200;
    if (status === 'timeout') throw Error('simulated timeout');
    if (status === 'rejected') return Response.json({success:false});
    return Response.json({id:'mock'}, {status, headers:{'Retry-After':'0'}});
  }, { RESEND_API_KEY:'mock', FORM_TOKEN_SECRET:'mock-only', GHL_APPOINTMENT_WEBHOOK_URL:'https://services.leadconnectorhq.com/mock' });
  const { POST } = load('src/app/api/submit/route.ts');
  const { mintFormToken } = load('src/lib/formToken.ts');
  async function submit(fields = {}) {
    const body = { ...base, kind:'appointment', newPatient:'Yes', attribution:{gclid:'synthetic'},
      submissionId:'00000000-0000-4000-8000-000000000001', formToken:mintFormToken(Date.now()-5000), ...fields };
    const res = await POST(new Request('https://example.invalid/api/submit', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
    }));
    return { status:res.status, ...await res.json() };
  }
  return { submit, calls, steps:() => calls.map(c => c.step) };
}

test('one delivery for concurrent and repeated requests, distinct delivery after editing', async () => {
  const h = intake();
  const [a,b] = await Promise.all([h.submit(),h.submit()]);
  assert.deepEqual(a,b);
  assert.equal(a.adsEligible,true);
  assert.deepEqual(await h.submit(),a);
  assert.deepEqual(h.steps(),['notice','ghl','receipt']);
  assert.ok(h.calls[0].body.text.includes(h.calls[1].body.submission_id));
  assert.equal(h.calls[0].key,'notice/'+h.calls[1].body.submission_id);
  assert.equal(h.calls[2].key,'receipt/'+h.calls[1].body.submission_id);
  assert.equal((await h.submit({newPatient:'No'})).adsEligible,false);
  assert.equal(h.calls.length,6);
});

test('only new patients with Google attribution qualify for the Ads event', async () => {
  for (const [fields,lead,ads] of [
    [{kind:'contact'},false,false], [{newPatient:''},false,false], [{newPatient:'Not sure'},false,false],
    [{attribution:{}},true,false], [{attribution:{utm_source:'google',utm_medium:'organic'}},true,false],
    [{attribution:{utm_source:'google',utm_medium:'cpc'}},true,true],
    [{kind:'campaign',campaign:'emergency',email:'',answers:{problem:'Something else',reachTime:'This morning'}},true,true],
  ]) {
    const result = await intake().submit(fields);
    assert.equal(result.newPatientLead,lead);
    assert.equal(result.adsEligible,ads);
  }
});

test('failed or uncertain CRM handoffs retain the practice notice and suppress conversions', async () => {
  for (const failure of [503, 'timeout', 'rejected', 400]) {
    const h = intake({ghl:[failure]});
    const result = await h.submit();
    assert.equal(result.status,202);
    assert.equal(result.crmAccepted,false);
    assert.equal(result.adsEligible,false);
    assert.equal(result.newPatientLead,false);
    assert.deepEqual(h.steps(),['notice','ghl','review','receipt']);
    assert.ok(h.calls[2].body.text.includes(h.calls[1].body.submission_id));
    assert.ok(!h.calls[2].body.text.includes(base.name));
    await h.submit();
    assert.equal(h.calls.length,4);
  }
});

test('rate limiting, mail transport retries, notice failures and receipt failures', async () => {
  const h = intake({notice:['timeout'],ghl:[429],receipt:[500]});
  const result = await h.submit();
  assert.equal(result.confirmed,false);
  assert.equal(result.adsEligible,true);
  assert.deepEqual(h.steps(),['notice','notice','ghl','ghl','receipt']);
  assert.deepEqual(h.calls[0],h.calls[1]);
  assert.deepEqual(h.calls[2],h.calls[3]);
  for (const failure of [400,409,503]) {
    const broken = intake({notice:[failure]});
    assert.equal((await broken.submit()).status,502);
    assert.ok(!broken.steps().includes('ghl'));
  }
});

test('invalid tokens, short phone numbers and invalid patient choices never reach providers', async () => {
  const h = intake();
  for (const fields of [{formToken:''},{phone:'1234567'},{newPatient:'invalid'}]) {
    assert.equal((await h.submit(fields)).status,400);
  }
  assert.equal(h.calls.length,0);
});
