import {afterEach,describe,expect,it,vi} from 'vitest'
import {api,downloadXlsx,loginWithFreshCsrf,setCsrf} from '../../src/lib/api'

afterEach(()=>vi.unstubAllGlobals())
function respond(body:string,status=200){vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(body,{status})))}
describe('API response failures',()=>{
  it('turns a plain text 404 into a safe error with its HTTP status',async()=>{
    respond('404 page not found',404)
    await expect(api('/auth/session')).rejects.toMatchObject({status:404,code:'ENDPOINT_NOT_FOUND'})
  })
  it('handles an HTML gateway failure during data loading and export',async()=>{
    respond('<html>private synthetic upstream failure</html>',502)
    await expect(api('/analytics/summary')).rejects.toMatchObject({status:502,code:'SERVICE_UNAVAILABLE'})
    await expect(downloadXlsx('/records/export',{},'test.xlsx')).rejects.toMatchObject({status:502,code:'SERVICE_UNAVAILABLE'})
  })
  it('handles malformed JSON even with a successful HTTP status',async()=>{
    respond('404 page not found')
    await expect(api('/auth/session')).rejects.toMatchObject({status:200,code:'INVALID_RESPONSE'})
  })
  it('preserves successful JSON responses',async()=>{
    respond('{"status":"ok"}')
    await expect(api('/auth/session')).resolves.toEqual({status:'ok'})
  })
  it('preserves the password-change event and safe server error code',async()=>{
    const dispatchEvent=vi.fn();vi.stubGlobal('window',{dispatchEvent})
    respond('{"detail":"PASSWORD_CHANGE_REQUIRED"}',403)
    await expect(api('/records')).rejects.toMatchObject({code:'PASSWORD_CHANGE_REQUIRED'})
    expect(dispatchEvent.mock.calls[0][0].type).toBe('portal-password-change-required')
  })
  it('does not replace aborted body reads with a response error',async()=>{
    const error=new DOMException('Aborted','AbortError')
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:()=>Promise.reject(error)}))
    await expect(api('/records')).rejects.toBe(error)
  })
})

describe('login CSRF recovery',()=>{
  function reply(data:unknown,status=200){return new Response(JSON.stringify(data),{status})}
  it('refreshes a stale token and retries only an explicit CSRF rejection once',async()=>{
    setCsrf('old-tab-token')
    const fetch=vi.fn()
      .mockResolvedValueOnce(reply({csrf_token:'fresh-token'}))
      .mockResolvedValueOnce(reply({detail:'CSRF_REQUIRED'},403))
      .mockResolvedValueOnce(reply({csrf_token:'newer-token'}))
      .mockResolvedValueOnce(reply({csrf_token:'signed-in',user:{id:2}}))
    vi.stubGlobal('fetch',fetch)
    await expect(loginWithFreshCsrf('viewer',' secret ')).resolves.toMatchObject({user:{id:2}})
    expect(fetch.mock.calls.map(call=>call[0])).toEqual(['/api/v1/auth/session','/api/v1/auth/login','/api/v1/auth/session','/api/v1/auth/login'])
    expect(fetch.mock.calls[1][1].headers['X-CSRF-Token']).toBe('fresh-token')
    expect(fetch.mock.calls[3][1].headers['X-CSRF-Token']).toBe('newer-token')
    expect(JSON.parse(fetch.mock.calls[3][1].body).password).toBe(' secret ')
  })
  it.each([['LOGIN_FAILED',401],['LOGIN_RATE_LIMIT',429],['ORIGIN_REJECTED',403],['SERVICE_UNAVAILABLE',503],['CSRF_REQUIRED',403]])('bounds retries for %s',async(code,status)=>{
    const fetch=vi.fn().mockImplementation((path:string)=>Promise.resolve(path.endsWith('/session')?reply({csrf_token:'fresh'}):reply({detail:code},status)))
    vi.stubGlobal('fetch',fetch)
    await expect(loginWithFreshCsrf('viewer','secret')).rejects.toMatchObject({code,status})
    expect(fetch).toHaveBeenCalledTimes(code==='CSRF_REQUIRED'?4:2)
  })
  it('does not retry a login with an uncertain network outcome',async()=>{
    const fetch=vi.fn().mockResolvedValueOnce(reply({csrf_token:'fresh'})).mockRejectedValueOnce(new TypeError('Network failed'))
    vi.stubGlobal('fetch',fetch)
    await expect(loginWithFreshCsrf('viewer','secret')).rejects.toThrow('Network failed')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
