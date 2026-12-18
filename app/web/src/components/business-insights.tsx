import {useQuery} from '@tanstack/react-query'
import {useSearch} from '@tanstack/react-router'
import {api,type Metric,type SearchState} from '@/lib/api'
import {useBusinessFilters} from './filter-panel'
import {Card} from './ui/card'
import {ErrorBox,Loading} from './shared'
import {Composition,type InsightDatum} from './business-insight-charts'

export function useBusinessSource(){const search=useSearch({strict:false}) as SearchState;return search.source==='ub'?'ub':'usaha'}

export function BusinessSectors({onSelect}:{onSelect?:(code:string)=>void}){
  const source=useBusinessSource();const filters=useBusinessFilters()
  const result=useQuery({queryKey:['business-sectors',source,filters],queryFn:({signal})=>api<Metric>('/analytics/query',{metric_id:source==='usaha'?'usaha.enumerated_count':'ub.enumerated_count',group_by:['kategori'],filters},undefined,{signal})})
  const reference=useQuery({queryKey:['reference-summary'],queryFn:()=>api<{category_labels:Record<string,string>}>('/references/summary'),staleTime:3600000})
  if(result.isPending)return <Loading variant="chart"/>
  if(result.error)return <ErrorBox error={result.error}/>
  const data:InsightDatum[]=(result.data?.rows||[]).map(row=>{
    const code=String(row.dimensions.kategori??'__MISSING__')
    return {code,name:code==='__MISSING__'?'Kategori belum tersedia':code.startsWith('__')?'Kategori belum dikenali':code+' · '+(reference.data?.category_labels[code]||'Kategori '+code),value:row.value==null?null:Number(row.value)}
  }).sort((a,b)=>(b.value??-1)-(a.value??-1))
  return <Card className="insight-sector-card"><div className="card-heading"><div><h2>Komposisi sektor usaha</h2><p>{source==='usaha'?'UMKM':'UB'}</p></div></div><Composition key={JSON.stringify([source,filters])} data={data} label="Komposisi sektor usaha" onSelect={onSelect} showPercentages sectorLayout/></Card>
}
