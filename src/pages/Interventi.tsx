import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { format, parseISO } from 'date-fns'

export default function Interventi() {
  const [clients, setClients] = useState<any[]>([])
  const [q, setQ] = useState('')
  const [clientId, setClientId] = useState('')
  const [rows, setRows] = useState<any[]>([])
  const [ultimi, setUltimi] = useState<any[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [filtro, setFiltro] = useState('tutti')
  const [limite, setLimite] = useState(20)
  const [menuAperto, setMenuAperto] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [editForm, setEditForm] = useState({ description: '', amount: '', payment_type: 'da_fatturare', intervention_date: '' })

  useEffect(() => {
    async function caricaClienti() {
      const tutti: any[] = []
      let start = 0
      while (true) {
        const { data } = await supabase.from('clients').select('id, name, alias').order('name').range(start, start + 999)
        if (!data || data.length === 0) break
        tutti.push(...data)
        if (data.length < 1000) break
        start += 1000
      }
      setClients(tutti)
    }
    caricaClienti()
    caricaUltimi()
  }, [limite])

  function caricaUltimi() {
    supabase.from('interventions').select('*, clients(name)').order('created_at', { ascending: false }).limit(limite).then(({ data }) => setUltimi(data || []))
  }

  function carica(id: string) {
    supabase.from('interventions').select('*').eq('client_id', id).order('created_at', { ascending: false }).limit(limite).then(({ data }) => setRows(data || []))
  }

  useEffect(() => {
    if (!clientId) { setRows([]); setSelected([]); return }
    carica(clientId)
  }, [clientId, limite])

  const trovati = q.trim().length < 2 ? [] : clients.filter(c => c.name.toLowerCase().includes(q.toLowerCase()) || ((c as any).alias || '').toLowerCase().includes(q.toLowerCase()))
  const cliente = clients.find(c => c.id === clientId)

  function toggle(id: string) {
    const row = rows.find(r => r.id === id)
    if (row?.invoice_id || row?.payment_type === 'garanzia') return
    setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  async function creaFattura() {
    if (!cliente || selected.length === 0) return alert('Seleziona almeno un intervento')
    const scelti = rows.filter(i => selected.includes(i.id) && !i.invoice_id && i.payment_type !== 'garanzia')
    if (!scelti.length) return alert('Quelli selezionati sono gia fatturati o in garanzia')
    if (!confirm('Creare una fattura con ' + scelti.length + ' intervento/i?')) return
    setBusy(true)
    const year = new Date().getFullYear()
    const { data: esistenti } = await supabase.from('invoices').select('invoice_number, invoice_type')
    const usati = (esistenti || []).filter(x => (x.invoice_type || 'fattura') === 'fattura').map(x => {
      const m = String(x.invoice_number || '').match(/^(\d+)\/(\d{4})$/)
      return m && Number(m[2]) === year ? Number(m[1]) : 0
    })
    const numero = (Math.max(0, ...usati) + 1) + '/' + year
    const inv = await supabase.from('invoices').insert({
      invoice_number: numero,
      sdi_status: 'bozza',
      client_id: cliente.id,
      invoice_type: 'fattura',
      oggetto: 'Interventi (' + scelti.length + ')',
      invoice_date: format(new Date(), 'yyyy-MM-dd'),
    }).select().single()
    if (inv.error || !inv.data) { setBusy(false); return alert(inv.error?.message || 'Fattura non creata') }
    await supabase.from('invoice_items').insert(scelti.map(item => ({
      invoice_id: inv.data.id,
      name: format(parseISO(item.intervention_date), 'dd/MM/yyyy') + ' - ' + item.description,
      description: item.description,
      quantity: 1,
      unit_price: Number(item.amount || 0),
      vat_rate: 22,
    })))
    for (const item of scelti) {
      await supabase.from('interventions').update({ invoice_id: inv.data.id, invoice_number: numero, payment_type: 'fatturato' }).eq('id', item.id)
    }
    setBusy(false)
    setSelected([])
    carica(cliente.id)
    caricaUltimi()
    window.open('https://fatture-self.vercel.app/fattura/' + inv.data.id, '_blank')
  }

  async function elimina(id: string) {
    if (!confirm('Eliminare questo intervento?')) return
    await supabase.from('interventions').delete().eq('id', id)
    if (clientId) carica(clientId)
    caricaUltimi()
  }

  function iniziaEdit(item: any) {
    setEditing(item.id)
    setEditForm({
      description: item.description || '',
      amount: String(item.amount || ''),
      payment_type: item.payment_type || 'da_fatturare',
      intervention_date: item.intervention_date || '',
    })
  }


  async function segnaRapido(items: any[], tipo: 'pagato' | 'garanzia' | 'abbonamento') {
    for (const it of items) {
      await supabase.from('interventions').update({ payment_type: tipo, amount: tipo === 'garanzia' || tipo === 'abbonamento' ? 0 : undefined }).eq('id', it.id)
    }
    if (clientId) carica(clientId)
    else caricaUltimi()
  }

  async function salvaEdit() {
    if (!editing) return
    await supabase.from('interventions').update({
      description: editForm.description,
      amount: editForm.payment_type === 'garanzia' ? 0 : Number(editForm.amount || 0),
      payment_type: editForm.payment_type,
      intervention_date: editForm.intervention_date,
    }).eq('id', editing)
    setEditing(null)
    if (clientId) carica(clientId)
    caricaUltimi()
  }

  function filtra(r: any) {
    if (filtro === 'pagato') return r.payment_type === 'pagato'
    if (filtro === 'pos') return r.payment_type === 'pos'
    if (filtro === 'bonifico') return r.payment_type === 'bonifico'
    if (filtro === 'da_fatturare') return !r.invoice_id && r.payment_type !== 'garanzia' && r.payment_type !== 'fatturato'
    if (filtro === 'fatturato') return r.payment_type === 'fatturato' || !!r.invoice_id
    if (filtro === 'garanzia') return r.payment_type === 'garanzia'
    if (filtro === 'abbonamento') return r.payment_type === 'abbonamento'
    return true
  }

  function raggruppa(lista: any[]) {
    const g: Record<string, any[]> = {}
    for (const r of lista) {
      const k = (r.client_id || '') + '_' + String(r.intervention_date || '').slice(0, 10)
      if (!g[k]) g[k] = []
      g[k].push(r)
    }
    return Object.values(g)
  }

  const visibili = rows.filter(filtra)
  const ultimiFiltrati = ultimi.filter(filtra)
  const gruppiCliente = raggruppa(visibili)
  const gruppiUltimi = raggruppa(ultimiFiltrati)

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Interventi</h1>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cerca cliente, almeno 2 lettere..." className="w-full border rounded-lg px-3 py-2" />
      {q.trim().length >= 2 && !clientId ? (
        <div className="bg-white rounded-xl shadow divide-y">
          {trovati.map(c => (
            <button key={c.id} type="button" onClick={() => { setClientId(c.id); setQ('') }} className={'block w-full text-left px-3 py-2 text-sm ' + (clientId === c.id ? 'bg-blue-50 font-medium' : '')}>{c.name}</button>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setFiltro('tutti')} className={'px-3 py-1.5 rounded-full text-sm ' + (filtro === 'tutti' ? 'bg-slate-900 text-white' : 'border')}>Tutti</button>
        <button type="button" onClick={() => setFiltro('da_fatturare')} className={'px-3 py-1.5 rounded-full text-sm ' + (filtro === 'da_fatturare' ? 'bg-amber-600 text-white' : 'border')}>Da fatturare</button>
        <button type="button" onClick={() => setFiltro('pagato')} className={'px-3 py-1.5 rounded-full text-sm ' + (filtro === 'pagato' ? 'bg-green-600 text-white' : 'border')}>Pagato</button>
        <button type="button" onClick={() => setFiltro('pos')} className={'px-3 py-1.5 rounded-full text-sm ' + (filtro === 'pos' ? 'bg-blue-600 text-white' : 'border')}>Pagato con POS</button>
        <button type="button" onClick={() => setFiltro('bonifico')} className={'px-3 py-1.5 rounded-full text-sm ' + (filtro === 'bonifico' ? 'bg-purple-600 text-white' : 'border')}>Paga con bonifico</button>
        <button type="button" onClick={() => setFiltro('fatturato')} className={'px-3 py-1.5 rounded-full text-sm ' + (filtro === 'fatturato' ? 'bg-emerald-600 text-white' : 'border')}>Fatturato</button>
        <button type="button" onClick={() => setFiltro('garanzia')} className={'px-3 py-1.5 rounded-full text-sm ' + (filtro === 'garanzia' ? 'bg-slate-600 text-white' : 'border')}>In garanzia</button>
        <button type="button" onClick={() => setFiltro('abbonamento')} className={'px-3 py-1.5 rounded-full text-sm ' + (filtro === 'abbonamento' ? 'bg-teal-600 text-white' : 'border')}>Compreso nell abbonamento</button>
      </div>
      {cliente ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{cliente.name} · {visibili.length} interventi</p>
            <button type="button" onClick={() => setLimite(20)} className={'text-xs px-2 py-1 rounded border ' + (limite === 20 ? 'bg-slate-800 text-white' : '')}>20</button>
            <button type="button" onClick={() => setLimite(50)} className={'text-xs px-2 py-1 rounded border ' + (limite === 50 ? 'bg-slate-800 text-white' : '')}>50</button>
            <button type="button" onClick={() => setLimite(100)} className={'text-xs px-2 py-1 rounded border ' + (limite === 100 ? 'bg-slate-800 text-white' : '')}>100</button>
          </div>
          <button type="button" onClick={creaFattura} disabled={selected.length === 0 || busy} className="bg-violet-700 text-white px-4 py-2 rounded-lg text-sm disabled:opacity-40">
            {busy ? 'Creazione...' : 'Crea fattura (' + selected.length + ')'}
          </button>
          {gruppiCliente.map(items => (
            <div key={items[0].id} className="bg-white rounded-xl shadow p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{format(parseISO(items[0].intervention_date), 'dd/MM/yyyy')} · {cliente.name}</p>
                <div className="flex gap-2 items-center">
                  <div className="relative">
                    <button type="button" onClick={() => setMenuAperto(menuAperto === items[0].id ? '' : items[0].id)} className="w-6 h-6 border rounded text-slate-600 leading-none" title="Scegli stato">▾</button>
                    {menuAperto === items[0].id ? (
                      <div className="absolute right-0 z-10 mt-1 bg-white border rounded shadow text-sm min-w-[180px]">
                        <button type="button" onClick={() => { segnaRapido(items, 'pagato'); setMenuAperto('') }} className="block w-full text-left px-3 py-1.5 hover:bg-slate-50">Pagato</button>
                        <button type="button" onClick={() => { segnaRapido(items, 'garanzia'); setMenuAperto('') }} className="block w-full text-left px-3 py-1.5 hover:bg-slate-50">In garanzia</button>
                        <button type="button" onClick={() => { segnaRapido(items, 'abbonamento'); setMenuAperto('') }} className="block w-full text-left px-3 py-1.5 hover:bg-slate-50">Compreso nell abbonamento</button>
                      </div>
                    ) : null}
                  </div>
                  {['pagato','garanzia','abbonamento'].includes(items[0].payment_type) ? (
                    <span className="text-xs font-medium text-green-600">
                      {items[0].payment_type === 'pagato' ? 'Pagato' : items[0].payment_type === 'garanzia' ? 'In garanzia' : 'Compreso nell abbonamento'}
                    </span>
                  ) : null}
                </div>
              </div>
              {items.map(item => (
                <div key={item.id} className="border-t pt-2 space-y-1">
                  {editing === item.id ? (
                    <div className="space-y-2">
                      <input type="date" value={editForm.intervention_date} onChange={e => setEditForm(f => ({ ...f, intervention_date: e.target.value }))} className="w-full border rounded px-2 py-1" />
                      <input value={editForm.description} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} className="w-full border rounded px-2 py-1" />
                      <select value={editForm.payment_type} onChange={e => setEditForm(f => ({ ...f, payment_type: e.target.value }))} className="w-full border rounded px-2 py-1">
                        <option value="da_fatturare">Da fatturare</option>
                        <option value="pagato">Pagato</option>
                        <option value="pos">Pagato con POS</option>
                        <option value="bonifico">Paga con bonifico</option>
                        <option value="garanzia">In garanzia</option>
                        <option value="fatturato">Fatturato</option>
                      </select>
                      <input type="number" step="0.01" value={editForm.amount} onChange={e => setEditForm(f => ({ ...f, amount: e.target.value }))} placeholder="Importo" className="w-full border rounded px-2 py-1" />
                      <div className="flex gap-2">
                        <button type="button" onClick={salvaEdit} className="bg-blue-600 text-white px-3 py-1 rounded text-sm">Salva</button>
                        <button type="button" onClick={() => setEditing(null)} className="border px-3 py-1 rounded text-sm">Annulla</button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        {item.payment_type === 'garanzia' ? null : item.invoice_id || item.payment_type === 'fatturato' ? <p className="text-xs text-green-700">Fatturato · {item.invoice_number || ''}</p> : (
                          <label className="text-sm flex gap-2 items-center"><input type="checkbox" checked={selected.includes(item.id)} onChange={() => toggle(item.id)} /> Da fatturare</label>
                        )}
                        <p className="text-sm text-slate-600 break-words">{item.description}</p>
                        <p className="text-xs text-slate-500">{Number(item.amount || 0).toFixed(2)} EUR</p>
                        <div className="flex gap-2 mt-1">
                          <button type="button" onClick={() => iniziaEdit(item)} className="text-blue-600 text-xs">Modifica</button>
                          <button type="button" onClick={() => elimina(item.id)} className="text-red-600 text-xs">Elimina</button>
                        </div>
                      </div>

                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-slate-500">Ultimi {limite} interventi</p>
            <button type="button" onClick={() => setLimite(20)} className={'text-xs px-2 py-1 rounded border ' + (limite === 20 ? 'bg-slate-800 text-white' : '')}>20</button>
            <button type="button" onClick={() => setLimite(50)} className={'text-xs px-2 py-1 rounded border ' + (limite === 50 ? 'bg-slate-800 text-white' : '')}>50</button>
            <button type="button" onClick={() => setLimite(100)} className={'text-xs px-2 py-1 rounded border ' + (limite === 100 ? 'bg-slate-800 text-white' : '')}>100</button>
          </div>
          {gruppiUltimi.map(items => (
            <div key={items[0].id} className="bg-white rounded-xl shadow p-4 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link to={'/client/' + items[0].client_id} className="font-medium text-blue-600">{format(parseISO(items[0].intervention_date), 'dd/MM/yyyy')} · {items[0].clients?.name || 'Cliente'}</Link>
                <div className="flex gap-2 items-center">
                  <div className="relative">
                    <button type="button" onClick={() => setMenuAperto(menuAperto === items[0].id ? '' : items[0].id)} className="w-6 h-6 border rounded text-slate-600 leading-none" title="Scegli stato">▾</button>
                    {menuAperto === items[0].id ? (
                      <div className="absolute right-0 z-10 mt-1 bg-white border rounded shadow text-sm min-w-[180px]">
                        <button type="button" onClick={() => { segnaRapido(items, 'pagato'); setMenuAperto('') }} className="block w-full text-left px-3 py-1.5 hover:bg-slate-50">Pagato</button>
                        <button type="button" onClick={() => { segnaRapido(items, 'garanzia'); setMenuAperto('') }} className="block w-full text-left px-3 py-1.5 hover:bg-slate-50">In garanzia</button>
                        <button type="button" onClick={() => { segnaRapido(items, 'abbonamento'); setMenuAperto('') }} className="block w-full text-left px-3 py-1.5 hover:bg-slate-50">Compreso nell abbonamento</button>
                      </div>
                    ) : null}
                  </div>
                  {['pagato','garanzia','abbonamento'].includes(items[0].payment_type) ? (
                    <span className="text-xs font-medium text-green-600">
                      {items[0].payment_type === 'pagato' ? 'Pagato' : items[0].payment_type === 'garanzia' ? 'In garanzia' : 'Compreso nell abbonamento'}
                    </span>
                  ) : null}
                </div>
              </div>
              {items.map(item => (
                <div key={item.id} className="border-t pt-2">
                  <p className="text-sm text-slate-600">{item.description}</p>
                  <p className="text-xs text-slate-500">{Number(item.amount || 0).toFixed(2)} EUR</p>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
