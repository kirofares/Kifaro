import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import { webcrypto } from 'node:crypto'
const shared = await readFile(new URL('../supabase/functions/_shared/checkout-routing.ts', import.meta.url), 'utf8')
const moduleSource = await readFile(new URL('../supabase/functions/paymob-module-checkout/index.ts', import.meta.url), 'utf8')
const compile = s => ts.transpileModule(s, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText
const routing = vm.runInNewContext(compile(shared.replace('export function','function'))+'\ncheckoutRouting', {URL})
const env = {PAYMOB_MODE:'sandbox',PAYMOB_RETURN_URL:'https://staging.example.invalid/#/payment/return',PAYMOB_EXPECTED_SUPABASE_URL:'https://stage-db.example.invalid',SUPABASE_URL:'https://stage-db.example.invalid'}
for (const [name, changes] of [
 ['missing return',{PAYMOB_RETURN_URL:undefined}],['missing mode',{PAYMOB_MODE:undefined}],
 ['unknown mode',{PAYMOB_MODE:'test-ish'}],['HTTP return',{PAYMOB_RETURN_URL:'http://staging.example.invalid/#/payment/return'}],
 ['credential URL',{PAYMOB_RETURN_URL:'https://user:password@staging.example.invalid/#/payment/return'}],
 ['wrong route',{PAYMOB_RETURN_URL:'https://staging.example.invalid/#/login'}],
 ['untrusted query',{PAYMOB_RETURN_URL:'https://staging.example.invalid/?next=evil#/payment/return'}],
 ['production return',{PAYMOB_RETURN_URL:'https://kifaroedu.com/#/payment/return'}],
 ['production return DNS trailing dot',{PAYMOB_RETURN_URL:'https://kifaroedu.com./#/payment/return'}],
 ['production backend DNS trailing dot',{SUPABASE_URL:'https://gwwauaybbqmzbwvpbxly.supabase.co.',PAYMOB_EXPECTED_SUPABASE_URL:'https://gwwauaybbqmzbwvpbxly.supabase.co.'}],
 ['production backend',{SUPABASE_URL:'https://gwwauaybbqmzbwvpbxly.supabase.co',PAYMOB_EXPECTED_SUPABASE_URL:'https://gwwauaybbqmzbwvpbxly.supabase.co'}],
 ['unexpected project',{SUPABASE_URL:'https://other.example.invalid'}],
]) test(`routing: rejects ${name}`,()=>assert.equal(routing(k=>({...env,...changes})[k]),null))
test('routing: configured isolated target is retained exactly',()=>assert.equal(routing(k=>env[k]).returnUrl,env.PAYMOB_RETURN_URL))
test('routing: explicit live mode can use production routing',()=>assert.ok(routing(k=>({...env,PAYMOB_MODE:'live',PAYMOB_RETURN_URL:'https://kifaroedu.com/#/payment/return'})[k])))
function fixture() {
 const config={...env,SUPABASE_ANON_KEY:'fake',SUPABASE_SERVICE_ROLE_KEY:'fake',PAYMOB_SECRET_KEY:'fake',PAYMOB_PUBLIC_KEY:'fake',PAYMOB_HMAC_SECRET:'fake',PAYMOB_INTEGRATION_ID_CARD:'1'}
 const rows={profiles:[{id:'student',medical_year:1,phone_no:'test-phone'}],module_products:[{module_code:'TEST-1',academic_year:1,product_type:'mcq',price_egp:100,enabled:true}],module_entitlements:[]}
 const calls=[];let handler
 const client={auth:{getUser:async()=>({data:{user:{id:'student'}}})},rpc:async()=>({data:true}),from(table){let list=rows[table];return {select(){return this},eq(k,v){list=list.filter(r=>r[k]===v);return this},maybeSingle:async()=>({data:list[0]||null})}}}
 vm.runInNewContext(compile(shared.replace('export function','function')+'\n'+moduleSource.replace(/^import .*\n/gm,'')),{URL,Request,Response,TextEncoder,btoa,crypto:webcrypto,createClient:()=>client,Deno:{env:{get:k=>config[k]},serve:fn=>handler=fn},fetch:async(url,options)=>{calls.push(JSON.parse(options.body));return new Response(JSON.stringify({client_secret:'synthetic'}))}})
 return {config,rows,calls,request:(body={})=>handler(new Request('https://stage-db.example.invalid/functions/v1/paymob-module-checkout',{method:'POST',headers:{Authorization:'Bearer fake'},body:JSON.stringify({moduleCode:'TEST-1',productType:'mcq',...body})}))}
}
for(const key of ['PAYMOB_MODE','PAYMOB_RETURN_URL','PAYMOB_EXPECTED_SUPABASE_URL']) test(`module checkout: missing ${key} blocks provider`,async()=>{const f=fixture();delete f.config[key];assert.equal((await f.request()).status,503);assert.equal(f.calls.length,0)})
test('module checkout: server year cannot be overridden',async()=>{const f=fixture();f.rows.profiles[0].medical_year=2;assert.equal((await f.request({medical_year:1})).status,403);assert.equal(f.calls.length,0)})
test('module checkout: correct-year card uses isolated endpoints and server price',async()=>{const f=fixture();assert.equal((await f.request({returnUrl:'https://evil.invalid',amount:1})).status,200);assert.equal(f.calls[0].redirection_url,env.PAYMOB_RETURN_URL);assert.equal(f.calls[0].notification_url,env.SUPABASE_URL+'/functions/v1/paymob-webhook');assert.equal(f.calls[0].amount,10000);assert.deepEqual(f.calls[0].payment_methods,[1])})
