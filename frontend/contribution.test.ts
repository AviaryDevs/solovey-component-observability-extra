import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const host=vi.hoisted(()=>({register:vi.fn(),get:vi.fn(),mounted:vi.fn()}))
vi.mock('@solovey/component-ui',()=>({registerComponent:host.register,HttpUtils:{get:host.get},i18n:{global:{t:(key:string)=>key}}}))
vi.mock('@solovey/component-ui/observation',()=>({useUiMode:()=>({mode:{value:'nexus'}})}))
vi.mock('notivue',()=>({push:{success:vi.fn(),error:vi.fn()}}))
vi.mock('vue',async original=>({...await original<typeof import('vue')>(),onMounted:host.mounted}))
import { register } from './index'
import { useDiagnosticsPage } from './composables/useDiagnosticsPage'
import en from './locales/en'
import fa from './locales/fa'
import ru from './locales/ru'
import viLocale from './locales/vi'
import zhcn from './locales/zhcn'
import zhtw from './locales/zhtw'
const keys=(v:Record<string,unknown>,prefix=''):string[]=>Object.entries(v).flatMap(([k,x])=>typeof x==='object'&&x!==null?keys(x as Record<string,unknown>,prefix+k+'.'):[prefix+k]).sort()
beforeEach(()=>vi.clearAllMocks())
afterEach(() => vi.unstubAllGlobals())
describe('local authorized UI contribution',()=>{
 it('preserves routes, permissions, navigation and six locale loaders',()=>{register();const c=host.register.mock.calls[0]![0];expect(c.id).toBe('observability-extra');expect(c.routes.map((r:Record<string,unknown>)=>r.path)).toEqual(['/audit','/diagnostics']);expect(c.routes.map((r:{access:unknown})=>r.access)).toEqual([{hostScope:'local',surface:'operations',permission:'audit.read'},{hostScope:'local',surface:'operations',permission:'diagnostics.read'}]);expect(c.nav.map((n:{order:number})=>n.order)).toEqual([120,121]);expect(Object.keys(c.locales).sort()).toEqual(['en','fa','ru','vi','zhHans','zhHant'])})
 it.each([en,fa,ru,viLocale,zhcn,zhtw])('retains the existing locale contribution and English fallback',locale=>{const actual=keys(locale);expect(actual).toEqual(expect.arrayContaining(['audit.title','diagnostics.title']));expect(actual.every(key=>keys(en).includes(key))).toBe(true)})
 it('reads core reports and clamps Log Inspector requests without owning the data',async()=>{const page=useDiagnosticsPage();host.get.mockResolvedValueOnce({success:true,obj:{generatedAt:1700,health:{status:'healthy',counts:{ok:3}},checks:[]}}).mockResolvedValueOnce({success:true,obj:[]});await page.refreshAll();expect(host.get).toHaveBeenCalledWith('api/diagnostics/report');expect(page.loading.value).toBe(false);expect(page.counts.value.ok).toBe(3);page.logFilters.value.count=10000;host.get.mockResolvedValueOnce({success:true,obj:[]});await page.loadLogs();expect(host.get).toHaveBeenLastCalledWith('api/logs/entries',expect.objectContaining({count:500}));expect(page.logsLoading.value).toBe(false)})
 it('retains report and log errors and clears loading after rejection',async()=>{const page=useDiagnosticsPage();host.get.mockResolvedValue({success:false,msg:'denied'});await page.refreshAll();expect(page.error.value).toBe('denied');host.get.mockRejectedValueOnce(Error('offline'));await expect(page.loadLogs()).rejects.toThrow('offline');expect(page.logsLoading.value).toBe(false)})
})

describe('diagnostic support export', () => {
  it('copies and downloads only the support projection', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() }
    const file = vi.fn((blob: Blob) => {
      expect(blob.type).toBe('application/json')
      return 'blob:fixture'
    })
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    vi.stubGlobal('document', { createElement: () => link, body: { appendChild: vi.fn() } })
    vi.stubGlobal('URL', { createObjectURL: file, revokeObjectURL: vi.fn() })

    const page = useDiagnosticsPage()
    page.report.value = { generatedAt: 1, settings: { webDomain: 'private.example.test' } }
    const shared = { schema: 'solovey.diagnostics-support/v1', report: { generatedAt: 2, logCounts: { error: 1 } } }
    host.get.mockResolvedValue({ success: true, obj: shared })
    await page.copyReport()
    await page.downloadBundle()
    expect(host.get.mock.calls).toEqual([
      ['api/diagnostics/bundle', { view: 'support' }],
      ['api/diagnostics/bundle', { view: 'support' }],
    ])
    expect(JSON.parse(writeText.mock.calls[0]![0])).toEqual(shared.report)
    expect(JSON.parse(await file.mock.calls[0]![0].text())).toEqual(shared)
    expect(link.click).toHaveBeenCalledOnce()
  })

  it('does not fall back to an older detailed bundle', async () => {
    const writeText = vi.fn()
    const file = vi.fn()
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    vi.stubGlobal('URL', { createObjectURL: file })
    const page = useDiagnosticsPage()
    page.report.value = { generatedAt: 1 }
    host.get.mockResolvedValue({ success: true, obj: { report: { system: { hostName: 'private' } } } })
    await page.copyReport()
    await page.downloadBundle()
    expect(writeText).not.toHaveBeenCalled()
    expect(file).not.toHaveBeenCalled()
    expect(page.error.value).toBe('diagnostics.supportBundleUnavailable')
  })
})
