import {Suspense,lazy,useEffect,useRef,useState} from 'react'
import {Link,Navigate,Outlet,useLocation} from '@tanstack/react-router'
import {BarChart3,Coffee,Heart,Building2,ChevronRight,Database,Grid2X2,House,LogOut,Menu,X,Settings2,ShieldCheck} from 'lucide-react'
import {useAuth} from '@/auth'
import {roleNames} from '@/lib/utils'
import {Button} from '@/components/ui/button'
import {ErrorBox,Loading} from '@/components/shared'
const Login=lazy(()=>import('@/pages/login').then(m=>({default:m.Login})))
const Commitment=lazy(()=>import('@/pages/commitment').then(m=>({default:m.Commitment})))
const PasswordChange=lazy(()=>import('@/pages/password-change').then(m=>({default:m.PasswordChange})))
import censusLogo from '@/assets/logo-se2026.jpg'
import {ActivityTracker} from '@/components/activity-tracker'

export function Root(){return <><ActivityTracker/><RootContent/></>}
function RootContent(){
  const {session,loading,error,refresh}=useAuth()
  const location=useLocation()
  const returnTo=useRef('/usaha')
  const [mobile,setMobile]=useState(false)
  useEffect(()=>{setMobile(false)},[location.pathname])
  useEffect(()=>{
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')setMobile(false)}
    window.addEventListener('keydown',escape)
    return()=>window.removeEventListener('keydown',escape)
  },[])
  if(loading)return <div className="boot-skeleton"><div className="boot-skeleton-brand"><BarChart3 size={24}/><strong>LENSA SE2026</strong></div><Loading variant="dashboard" label="Memuat LENSA SE2026..."/></div>
  if(error)return <div className="boot-loading"><ErrorBox error={error} retry={()=>void refresh().catch(()=>{})}/></div>
  if(!session?.user){
    if(location.pathname!=='/login'){
      returnTo.current=location.href
      return <Navigate to="/login" search={{}} replace/>
    }
    return <Suspense fallback={<div className="route-loading" role="status">Memuat halaman...</div>}><Login/></Suspense>
  }
  if(location.pathname==='/login')return <Navigate to={returnTo.current} replace/>
  if(session.password_change_required)return <Suspense fallback={<div className="route-loading" role="status">Memuat halaman...</div>}><PasswordChange/></Suspense>
  if(session.commitment_required)return <Suspense fallback={<div className="route-loading" role="status">Memuat halaman...</div>}><Commitment/></Suspense>
  const current=location.pathname.split('/')[1]||'dashboard'
  const titles:Record<string,string>={dashboard:'Dashboard',usaha:'Usaha',keluarga:'Keluarga',data:'Raw Data',kualitas:'Kualitas Data',referensi:'Referensi',pengaturan:'Pengaturan',monitoring:'Monitoring aktivitas',questionnaire:'Kuesioner'}
  return <div className={'app-layout '+(current==='questionnaire'?'reader-page':'')} key={session.user.id+':'+session.user.role}>
    <a href="#main-content" className="skip-link">Langsung ke konten</a>
    <header className="portal-header"><div className="portal-header-inner">
      <Link className="brand" to="/usaha" aria-label="Beranda LENSA SE2026"><img src={censusLogo} alt="Sensus Ekonomi 2026" width="48" height="60"/><span className="brand-title"><strong title="LENSA SE2026"><span className="brand-name-full">LENSA SE2026</span><span className="brand-name-short">LENSA</span></strong><small>Eksplorasi dan Analisis SE2026</small></span></Link>
      <nav id="primary-navigation" className={'primary-navigation '+(mobile?'is-open':'')} aria-label="Menu utama">
        <Link className="nav-item" to="/dashboard"><Grid2X2 size={17}/><span>Dashboard</span></Link>
        <Link className="nav-item" to="/usaha"><Building2 size={17}/><span>Usaha</span></Link>
        <Link className="nav-item" to="/keluarga"><House size={17}/><span>Keluarga</span></Link>
        <Link className={'nav-item '+(['data','questionnaire'].includes(current)?'current':'')} to="/data/$system" params={{system:'dtd'}}><Database size={17}/><span>Raw Data</span></Link>
      </nav>
      <UserMenu/>
      <Button variant="ghost" size="icon" className="mobile-menu" aria-label={mobile?'Tutup menu':'Buka menu'} aria-expanded={mobile} aria-controls="primary-navigation" onClick={()=>setMobile(!mobile)}>{mobile?<X size={22}/>:<Menu size={22}/>}</Button>
    </div></header>
    {mobile&&<button className="navigation-backdrop" aria-label="Tutup navigasi" onClick={()=>setMobile(false)}/>}
    <main id="main-content" className={'content '+(current==='questionnaire'?'content-wide':['dashboard','usaha','keluarga','data'].includes(current)?'content-domain':'')}>
      {!['questionnaire','monitoring','pengaturan'].includes(current)&&<nav className="page-breadcrumb" aria-label="Jejak navigasi"><Link to="/dashboard">Beranda</Link><ChevronRight size={13}/><span aria-current="page">{titles[current]||'Halaman tidak ditemukan'}</span></nav>}
      <Outlet/>
    </main>
    <footer className="app-footer"><p>Made with <Heart size={14} aria-label="love" className="footer-heart"/> and <Coffee size={14} aria-label="coffee"/> by <span>Novanni Indi Pradana</span></p></footer>
  </div>
}

function UserMenu(){
  const {session,logout}=useAuth()
  const [error,setError]=useState(false)
  const menu=useRef<HTMLDetailsElement>(null)
  useEffect(()=>{
    const close=(event:PointerEvent)=>{if(!menu.current?.contains(event.target as Node)&&menu.current)menu.current.open=false}
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&menu.current?.open){menu.current.open=false;menu.current.querySelector('summary')?.focus()}}
    document.addEventListener('pointerdown',close)
    document.addEventListener('keydown',escape)
    return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',escape)}
  },[])
  if(!session?.auth_enabled)return null
  const close=()=>{if(menu.current)menu.current.open=false}
  return <details className="user-menu account-dropdown" ref={menu}>
    <summary className="account-trigger" aria-label={'Menu akun '+session.user?.username}><span className="user-label"><strong>{session.user?.username}</strong><small>{roleNames[session.user?.role||'']}</small></span></summary>
    <nav className="account-dropdown-panel" aria-label="Menu akun">
      {session.user?.role==='admin'&&<><Link to="/monitoring" onClick={close}><ShieldCheck size={17}/>Logs</Link><Link to="/pengaturan" onClick={close}><Settings2 size={17}/>Users</Link></>}
      <button type="button" className="account-logout" aria-label="Keluar dari portal" onClick={()=>{setError(false);void logout().catch(()=>setError(true))}}><LogOut size={17}/>Logout</button>
      {error&&<p role="alert">Belum berhasil keluar. Coba lagi.</p>}
    </nav>
  </details>
}
