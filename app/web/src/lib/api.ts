let csrf=''
export function setCsrf(value:string) {csrf=value}

const messages:Record<string,string>={
  SERVICE_UNAVAILABLE:'Layanan data sedang tidak tersedia. Tunggu sebentar, lalu coba lagi.',
  ENDPOINT_NOT_FOUND:'Data atau layanan yang diminta tidak ditemukan. Coba kembali ke Dashboard.',
  INVALID_RESPONSE:'Respons layanan belum dapat dibaca. Coba lagi dalam beberapa saat.',
  ACTIVITY_RECORD_UNAVAILABLE:'Pencatatan aktivitas tidak tersedia. Periksa koneksi sebelum melanjutkan.',ACTIVITY_EXPORT_TOO_LARGE:'Hasil melebihi 10.000 catatan. Persempit rentang tanggal atau filter.',
  COMMITMENT_REQUIRED:'Setujui pakta integritas untuk melanjutkan.',COMMITMENT_VERSION_CHANGED:'Pakta integritas diperbarui. Silakan baca dan setujui kembali.',COMMITMENT_ACCEPTANCE_REQUIRED:'Persetujuan diperlukan untuk membuka portal.',
  LOGIN_REQUIRED:'Silakan masuk untuk melanjutkan.',SESSION_EXPIRED:'Sesi berakhir. Silakan masuk kembali.',
  LOGIN_FAILED:'Nama pengguna atau kata sandi belum sesuai, atau akun belum aktif.',LOGIN_RATE_LIMIT:'Percobaan untuk akun ini dibatasi sementara. Tunggu lima menit sejak percobaan pertama, lalu coba lagi atau hubungi administrator.',
  PASSWORD_CHANGE_REQUIRED:'Ganti kata sandi sementara sebelum melanjutkan.',PASSWORD_POLICY_REQUIRED:'Gunakan minimal 8 karakter, satu simbol, satu huruf besar, dan satu angka.',PASSWORD_MUST_DIFFER:'Kata sandi baru harus berbeda dari kata sandi lama.',PASSWORD_CONFIRMATION_MISMATCH:'Konfirmasi kata sandi belum sama.',CURRENT_PASSWORD_INVALID:'Kata sandi saat ini belum sesuai.',CSRF_REQUIRED:'Sesi keamanan perlu dimuat ulang.',
  DETAIL_ACCESS_REQUIRED:'Akun ini hanya memiliki akses agregat.',ADMIN_REQUIRED:'Fitur ini khusus administrator.',
  USERNAME_ALREADY_EXISTS:'Nama pengguna sudah digunakan.',INVALID_REQUEST:'Periksa kembali format isian.',
  USER_NOT_FOUND:'Akun tidak ditemukan. Muat ulang daftar pengguna.',SELF_DELETE_NOT_ALLOWED:'Akun yang sedang digunakan tidak dapat dihapus.',LAST_ADMIN_REQUIRED:'Harus ada minimal satu administrator aktif.',ROLE_CHANGE_NOT_ALLOWED:'Peran atau status akun Anda sendiri tidak dapat diubah.',
  ROSTER_KEY_NOT_AVAILABLE:'Roster ini tidak tersedia pada versi yang dipilih.',QUESTIONNAIRE_VERSION_NOT_AVAILABLE:'Versi kuesioner tidak tersedia.',
  INTERNAL_ERROR_NO_SOURCE_VALUES_LOGGED:'Data belum dapat dimuat. Coba kembali atau periksa layanan lokal.',
}
export class ApiError extends Error {constructor(public status:number,public code:string){super(messages[code]||'Permintaan belum dapat diproses.')}}

async function readResponse(response:Response,path:string):Promise<unknown>{
  let data:unknown
  try{data=await response.json()}catch(error){
    if(error instanceof Error&&error.name==='AbortError')throw error
    if(response.ok)throw new ApiError(response.status,'INVALID_RESPONSE')
  }
  if(!response.ok){
    const detail=data&&typeof data==='object'&&'detail' in data&&typeof data.detail==='string'?data.detail:''
    if(response.status===403&&detail==='PASSWORD_CHANGE_REQUIRED')window.dispatchEvent(new Event('portal-password-change-required'))
    if(response.status===403&&detail==='COMMITMENT_REQUIRED')window.dispatchEvent(new Event('portal-commitment-required'))
    if(response.status===401&&(!path.startsWith('/auth/')||['SESSION_EXPIRED','LOGIN_REQUIRED'].includes(detail)))window.dispatchEvent(new Event('portal-session-expired'))
    throw new ApiError(response.status,detail||(response.status===404?'ENDPOINT_NOT_FOUND':response.status>=500?'SERVICE_UNAVAILABLE':'REQUEST_FAILED'))
  }
  return data
}

export async function downloadXlsx(path:string,body:unknown,filename:string){
  const response=await fetch('/api/v1'+path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)})
  if(!response.ok)await readResponse(response,path)
  const blob=await response.blob();const url=URL.createObjectURL(blob)
  try{const anchor=document.createElement('a');anchor.href=url;anchor.download=filename;document.body.appendChild(anchor);anchor.click();anchor.remove()}finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
}

export async function api<T>(path:string,body?:unknown,method?:string,options?:{signal?:AbortSignal}):Promise<T> {
  const response=await fetch('/api/v1'+path,{
    method:method||(body===undefined?'GET':'POST'),credentials:'same-origin',cache:'no-store',signal:options?.signal,
    headers:{'Content-Type':'application/json',...(body!==undefined||method?{'X-CSRF-Token':csrf}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
  })
  const data=await readResponse(response,path)
  return data as T
}

export async function loginWithFreshCsrf(username:string,password:string):Promise<Session>{
  // Other tabs and expired sessions may have replaced the shared CSRF cookie.
  // Retry only an explicit CSRF rejection, before credentials were checked.
  for(let attempt=0;attempt<2;attempt++){
    const session=await api<Session>('/auth/session')
    setCsrf(session.csrf_token)
    try{return await api<Session>('/auth/login',{username,password})}
    catch(error){if(!(error instanceof ApiError)||error.code!=='CSRF_REQUIRED'||attempt===1)throw error}
  }
  throw new ApiError(403,'CSRF_REQUIRED')
}

export type User={id:number|null;username:string;role:string;can_detail:boolean;can_sensitive:boolean}
export type Session={expires_at?:number|null;server_time?:number;password_change_required?:boolean;commitment_required?:boolean;commitment_version?:string;business_focus_enabled?:boolean;auth_enabled:boolean;user:User|null;csrf_token:string;setup_required:boolean}
export type MetricRow={dimensions:Record<string,unknown>;eligible_rows:number|null;numerator:number|string|null;denominator:number|null;excluded_rows:number|null;value:number|string|null;percentage:string|null;suppressed:boolean}
export type Metric={metric_id:string;grain:string[];unit:string;period:string;interpretation_limits:string;rows:MetricRow[];location_concept:string}
export type Summary={counts:Record<string,MetricRow[]>;indicators:Metric[];region:Metric;baseline:string;suppression_note:string}
export type Geo={code:string;label:string}
export type DirectoryRow={kbli_title?:string|null;turnover?:import('./turnover').Turnover;member_number?:string|null;member_relationship?:string|null;member_gender?:string|null;member_age?:string|null;member_school?:string|null;member_diploma?:string|null;member_nik?:string|null;building_number?:string|null;member_count?:string|null;business_count?:string|null;family_address?:string|null;person_in_charge?:string|null;person_in_charge_nik?:string|null;business_address?:string|null;full_address?:string|null;business_phone?:string|null;business_mobile?:string|null;family_head?:string|null;family_kk?:string|null;map_coordinates?:{latitude:string;longitude:string}|null;map_status?:string;record_key:string;source:'dtd'|'ub';assignment_id:string;version:string|null;index1:string|null;title:string;status:string;status_label:string;kbli:string|null;kategori:string|null;kecamatan:string;desa:string;kecamatan_label:string;desa_label:string;sls?:string;subsls?:string;sls_label?:string|null;subsls_label?:string|null;rt?:string|null;rw?:string|null;geography_reference_status?:string;kind:string;kbli_state:string}
export type DirectoryResult={rows:DirectoryRow[];total:number;page:number;page_size:number;pages:number;grain:string}
export type QuestionnaireLocation={status:'AVAILABLE'|'UNAVAILABLE'|'RESTRICTED'|'UNMATCHED_VERSION'|'SOURCE_CONFLICT';latitude?:string;longitude?:string;source_object?:string;provenance?:string}
export type Question={question_id:string;question_text:string;mapping_status:string;source_object:string|null;source_field:string|null;roster:string|null;converter:string;value:string|null;label:string|null;status:string;reference_label?:string;parse_status:string|null;unit:string;period:string;note?:string;applicability?:'APPLICABLE'|'NOT_APPLICABLE'|'UNKNOWN';source_conflict?:boolean;display_format?:'number'|'text';numeric_value?:string|null;label_status?:string|null;display_state?:'VISIBLE'|'HIDDEN'|'UNKNOWN';availability_group?:string;availability_note?:string}
export type FormResult={turnover?:import('./turnover').Turnover;locations?:{root:QuestionnaireLocation;business:QuestionnaireLocation};form:'dtd'|'ub';assignment:{assignment_id:string;status_assignment:string;status_kuesioner:string;kecamatan:string;desa_kelurahan:string};assignment_context?:{kind:'KELUARGA'|'BKU'|'KELUARGA_BKU'|'UNKNOWN'|'UB';status:string};version:string|null;available_versions:string[];selections:Record<string,string|null>;rosters:Record<string,{index:string;label:string}[]>;sections:{section_id:string;title:string;questions:Question[];applicability?:'APPLICABLE'|'NOT_APPLICABLE'|'UNKNOWN';availability_note?:string;collapse_not_exported?:boolean}[];modules:{source:string;present:boolean;status:string}[];read_only:boolean;warning:string;questionnaire_version_status:string;truncated_rosters:string[]}
export type SearchState={turnover_group?:string;turnover_basis?:string;qualified?:string;enumerated?:string;kbli_q?:string;section?:string;tab?:string;kind?:string;source?:string;kecamatan?:string;desa?:string;sls?:string;subsls?:string;status?:string;page?:number;page_size?:number;sort?:string;direction?:string;kbli_category?:string;kbli_prefix?:string;kbli_state?:string;level?:number;prefix?:string;category?:string;block?:string;index1?:string;version?:string;business?:string;member?:string;meter?:string;office?:string}
export function validateSearch(input:Record<string,unknown>):SearchState {
  const allowed=['turnover_group','turnover_basis','qualified','enumerated','kbli_q','section','tab','kind','source','kecamatan','desa','sls','subsls','status','sort','direction','kbli_category','kbli_prefix','kbli_state','prefix','category','block','index1','version','business','member','meter','office']
  const output:Record<string,string|number>={}
  for(const key of allowed)if(typeof input[key]==='string' && (input[key] as string).length<=120)output[key]=input[key] as string
  for(const key of ['page','page_size','level'])if(input[key]!==undefined && Number.isFinite(Number(input[key])))output[key]=Math.max(1,Math.min(100000,Number(input[key])))
  return output
}

// Search text, including respondent names, is held only in process memory.
export const directoryMemory=new Map<string,{q:string;result?:DirectoryResult;payload?:Record<string,unknown>}>()
export let detailNavigation:{from:string;search:SearchState;scope:string;rows:DirectoryRow[];position:number;pages:number;payload:Record<string,unknown>}|null=null
export function setDetailNavigation(value:typeof detailNavigation){detailNavigation=value}
export function clearPrivateState(){directoryMemory.clear();detailNavigation=null}
