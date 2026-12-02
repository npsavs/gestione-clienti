import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import type { Client, Subscription } from '../types'
import { format, parseISO, addMonths } from 'date-fns'
import { it } from 'date-fns/locale'
const COLORI_TIPO: Record<string, string> = {
  'Classic': 'bg-blue-100 text-blue-800',
  'Premium': 'bg-purple-100 text-purple-800',
  'Premium Plus': 'bg-amber-100 text-amber-800',
  'Medium': 'bg-teal-100 text-teal-800',
  'Basic': 'bg-slate-200 text-slate-700',
  'Nuovo Impianto': 'bg-green-100 text-green-800',
}
function coloreTipo(t: string | null | undefined) {
  return COLORI_TIPO[t || ''] || 'bg-gray-100 text-gray-700'
}



const PACCHETTI_DEFAULT = ['Classic', 'Premium', 'Premium Plus', 'Medium', 'Basic', 'Nuovo Impianto']

export default function Dashboard() {
  const [clients, setClients] = useState<(Client & { subscription?: Subscription })[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('attivi')
  const [pacchetto, setPacchetto] = useState('')
  const [pacchetti, setPacchetti] = useState(PACCHETTI_DEFAULT)

  useEffect(() => { loadClients() }, [])

  async function loadClients() {
    setLoading(true)
    const tutti: any[] = []
    let start = 0
    while (true) {
      const { data: cl, error } = await supabase.from('clients').select('*').order('name').range(start, start + 999)
      if (error || !cl || cl.length === 0) break
      tutti.push(...cl)
      if (cl.length < 1000) break
      start += 1000
    }
    const { data: subsData } = await supabase.from('subscriptions').select('*').order('created_at', { ascending: false })
    const subMap: Record<string, any> = {}
    for (const s of subsData || []) {
      if (!subMap[s.client_id]) subMap[s.client_id] = s
    }
    setClients(tutti
      .map(client => ({ ...client, subscription: subMap[client.id] }))
      .filter(c => c.subscription && (c as any).kind !== 'fittizio'))
    setLoading(false)
    try {
      const { data: row } = await supabase.from('app_settings').select('value').eq('key', 'gestione').maybeSingle()
      if (Array.isArray(row?.value?.pacchetti)) setPacchetti(row.value.pacchetti)
    } catch {}
  }

  function getStatus(sub?: Subscription) {
    if (!sub || !sub.end_date) return { label: '-', color: 'bg-gray-200', key: 'nessuno' }
    const end = parseISO(sub.end_date)
    const now = new Date()
    const inizioMese = new Date(end.getFullYear(), end.getMonth(), 1)
    const fineMese = new Date(end.getFullYear(), end.getMonth() + 1, 1)
    if (now >= fineMese) return { label: 'Scaduto', color: 'bg-red-100 text-red-700', key: 'scaduti' }
    if (now >= inizioMese) return { label: 'In scadenza', color: 'bg-yellow-100 text-yellow-800', key: 'scadenza' }
    return { label: 'Attivo', color: 'bg-green-100 text-green-700', key: 'attivo' }
  }

  function exportScadenzeMese(offset: number) {
    const target = addMonths(new Date(), offset)
    const mese = target.getMonth()
    const anno = target.getFullYear()
    const nomeMese = format(target, 'MMMM yyyy', { locale: it })
    const daEsportare = clients.filter(c => {
      if (!c.subscription?.end_date) return false
      const end = parseISO(c.subscription.end_date)
      return end.getMonth() === mese && end.getFullYear() === anno
    })
    if (daEsportare.length === 0) return alert('Nessun cliente in scadenza a ' + nomeMese)
    const header = ['Nome', 'Email', 'Telefono', 'Tipo Abbonamento', 'Data Scadenza', 'SIM Wuarda']
    const rows = daEsportare.map(c => {
      const sub = c.subscription!
      const nSim = Number(((sub as any).notes || '').match(/SIM Wuarda: (\d+)/)?.[1] || 0)
      const simCell = nSim > 0 ? String(nSim) : 'No'
      return [c.name, c.email || '', c.phone || '', sub.package_type || '', format(parseISO(sub.end_date), 'dd/MM/yyyy'), simCell]
    })
    const csvContent = [header, ...rows].map(row => row.map(cell => '"' + cell + '"').join(';')).join('\n')
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'scadenze_' + format(target, 'MMMM_yyyy', { locale: it }) + '.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  const cerca = search.trim().toLowerCase()
  const base = clients.filter(c => {
    if (!cerca) return true
    return c.name.toLowerCase().includes(cerca) || ((c as any).alias || '').toLowerCase().includes(cerca) || (c.email || '').toLowerCase().includes(cerca) || (c.phone || '').includes(cerca)
  })

  function passaStato(c: (typeof base)[number]) {
    const key = getStatus(c.subscription).key
    if (filter === 'attivi' && key !== 'attivo') return false
    if (filter === 'scadenza' && key !== 'scadenza') return false
    if (filter === 'scaduti' && key !== 'scaduti') return false
    return true
  }

  const perStato = base.filter(passaStato)
  const filtered = perStato.filter(c => {
    if (pacchetto && (c.subscription?.package_type || '') !== pacchetto) return false
    return true
  })

  const nStato = (key: string) => base.filter(c => getStatus(c.subscription).key === key).length
  const nPack = (name: string) => perStato.filter(c => (c.subscription?.package_type || '') === name).length

  if (loading) return <div className="text-center py-10">Caricamento clienti...</div>

  return (
    <div>
      <div className="flex justify-between items-center mb-6 flex-wrap gap-2">
        <div className="flex items-center gap-4">
          <h1 className="text-2xl font-bold">Clienti</h1>
          <Link to="/kanban" className="text-sm text-blue-600">Vista Kanban</Link>
        </div>
        <Link to="/nuovo-cliente" className="bg-blue-600 text-white px-4 py-2 rounded-lg">+ Nuovo</Link>
      </div>
      <input type="text" placeholder="Cerca nome, alias, email o telefono..." value={search} onChange={e => setSearch(e.target.value)} className="w-full border rounded-lg px-4 py-2 mb-4" />
      <div className="flex gap-2 mb-3 flex-wrap">
        <button type="button" onClick={() => setFilter('tutti')} className={'px-4 py-1.5 rounded-full text-sm ' + (filter === 'tutti' ? 'bg-blue-600 text-white' : 'bg-gray-100')}>Tutti ({base.length})</button>
        <button type="button" onClick={() => setFilter('attivi')} className={'px-4 py-1.5 rounded-full text-sm ' + (filter === 'attivi' ? 'bg-green-600 text-white' : 'bg-gray-100')}>Contratti attivi ({nStato('attivo')})</button>
        <button type="button" onClick={() => setFilter('scadenza')} className={'px-4 py-1.5 rounded-full text-sm ' + (filter === 'scadenza' ? 'bg-yellow-500 text-white' : 'bg-gray-100')}>In scadenza ({nStato('scadenza')})</button>
        <button type="button" onClick={() => setFilter('scaduti')} className={'px-4 py-1.5 rounded-full text-sm ' + (filter === 'scaduti' ? 'bg-red-600 text-white' : 'bg-gray-100')}>Scaduti ({nStato('scaduti')})</button>
      </div>
      <div className="flex gap-2 mb-6 flex-wrap">
        <button type="button" onClick={() => setPacchetto('')} className={'px-4 py-1.5 rounded-full text-sm ' + (!pacchetto ? 'bg-slate-900 text-white' : 'bg-gray-100')}>Tutti i tipi ({perStato.length})</button>
        {pacchetti.map(p => (
          <button key={p} type="button" onClick={() => setPacchetto(p)} className={'px-4 py-1.5 rounded-full text-sm ' + (pacchetto === p ? 'bg-slate-900 text-white' : 'bg-gray-100')}>{p} ({nPack(p)})</button>
        ))}
        <button type="button" onClick={() => exportScadenzeMese(-1)} className="bg-emerald-600 text-white px-4 py-1.5 rounded-full text-sm">Esporta mese precedente</button>
        <button type="button" onClick={() => exportScadenzeMese(0)} className="bg-emerald-600 text-white px-4 py-1.5 rounded-full text-sm">Esporta scadenze del mese</button>
        <button type="button" onClick={() => exportScadenzeMese(1)} className="bg-emerald-600 text-white px-4 py-1.5 rounded-full text-sm">Esporta mese successivo</button>
      </div>
      {filtered.length === 0 ? (
        <p className="text-gray-500 text-center py-10">Nessun cliente</p>
      ) : (
        <div className="space-y-2">
          {filtered.map(client => {
            const status = getStatus(client.subscription)
            return (
              <div key={client.id} className="bg-white rounded-xl shadow p-4 space-y-2">
                <Link to={'/client/' + client.id} className="font-medium text-blue-600">{client.name}</Link>
                {(client as any).alias ? <p className="text-xs text-slate-500">Alias: {(client as any).alias}</p> : null}
                <p className="text-sm text-gray-600 break-words">{client.email || '-'} · {client.phone || '-'}</p>
                <p className="text-sm flex items-center gap-2 flex-wrap">
                  <span className={'px-2 py-0.5 rounded-full text-xs font-medium ' + (coloreTipo(client.subscription?.package_type || ''))}>{client.subscription?.package_type || '-'}</span>
                  {client.subscription?.end_date ? <span className="text-slate-500">Scade {format(parseISO(client.subscription.end_date), 'dd/MM/yyyy')}</span> : null}
                </p>
                <p className="text-sm text-slate-500">{(client.subscription as any)?.notes?.match(/SIM Wuarda: (\d+)/)?.[1] ? 'SIM Wuarda: ' + (client.subscription as any).notes.match(/SIM Wuarda: (\d+)/)[1] : client.subscription?.has_sim_wuarda ? 'SIM Wuarda' : ''}</p>
                <span className={'text-xs px-2 py-1 rounded-full ' + status.color}>{status.label}</span>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Link to={'/client/' + client.id} className="text-sm border px-3 py-1 rounded-lg">Scheda</Link>
                  {!client.subscription ? <Link to={'/client/' + client.id + '/modifica'} className="text-sm bg-blue-600 text-white px-3 py-1 rounded-lg">Aggiungi abbonamento</Link> : null}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
