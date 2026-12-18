// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import {cleanup,fireEvent,render,screen} from '@testing-library/react'
import {afterEach,beforeAll,describe,expect,it,vi} from 'vitest'
import {FilterPanel} from '@/components/filter-panel'
import {StatCard} from '@/components/shared'

beforeAll(()=>{
  Object.defineProperty(window,'matchMedia',{
    writable:true,
    value:vi.fn().mockImplementation((query:string)=>({matches:true,media:query,addEventListener:vi.fn(),removeEventListener:vi.fn()})),
  })
})
afterEach(cleanup)

describe('UX refinements',()=>{
  it('displays active filter count badge while preserving accessible toggle name',()=>{
    render(<FilterPanel title="Filter data" activeCount={3}><div>Isi filter</div></FilterPanel>)
    const toggle=screen.getByRole('button',{name:'Filter data'})
    expect(toggle).toHaveTextContent('3')
    expect(toggle).toHaveAttribute('title','Tutup filter (3 aktif)')
  })

  it('triggers StatCard drill-through once whether clicking the card body or the action icon',()=>{
    const onOpen=vi.fn()
    const {container}=render(<StatCard label="Keluarga" value={120} note="Data keluarga" icon={<span>I</span>} onClick={onOpen}/>)
    fireEvent.click(container.querySelector('.stat-card')!)
    expect(onOpen).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button',{name:'Lihat Keluarga'}))
    expect(onOpen).toHaveBeenCalledTimes(2)
  })
})
