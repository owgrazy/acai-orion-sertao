"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { supabase } from "@/lib/supabaseClient"
import AppHeader from "@/components/AppHeader"
import { ui } from "@/lib/ui"
import { updateStoreSettingsAction } from "../actions"
import { getStoreSlugFromPathname } from "@/lib/store-client"

export default function AdminStorePage(){
const storeSlug = getStoreSlugFromPathname(usePathname())

const [open,setOpen]=useState("18:00")
const [close,setClose]=useState("23:30")
const [closed,setClosed]=useState(false)
const [saving,setSaving]=useState(false)

async function load(){

const { data: store } = await supabase.from("stores").select("id").eq("slug", storeSlug).single()
const {data}=await supabase
.from("store_settings")
.select("*")
.eq("store_id", store?.id ?? "")
.single()

if(!data) return

setOpen(data.open_time)
setClose(data.close_time)
setClosed(data.force_closed)

}

useEffect(()=>{load()},[])

async function save(){

setSaving(true)

const result=await updateStoreSettingsAction({
open_time:open,
close_time:close,
force_closed:closed
}, storeSlug)

setSaving(false)

if(!result.ok){
alert(result.error)
return
}

alert("Configuração salva")

}

return(
<>
<AppHeader/>

<main style={ui.appBg}>
<section style={ui.page}>

<h1 style={ui.title}>Horário da Loja</h1>

<div style={ui.section}>

<label style={{color:"#fff"}}>

Abrir pedidos

<input
type="time"
value={open}
onChange={e=>setOpen(e.target.value)}
style={ui.input}
/>

</label>

<label style={{color:"#fff"}}>

Fechar pedidos

<input
type="time"
value={close}
onChange={e=>setClose(e.target.value)}
style={ui.input}
/>

</label>

<label style={{color:"#fff"}}>

<input
type="checkbox"
checked={closed}
onChange={e=>setClosed(e.target.checked)}
/>

Forçar loja fechada

</label>

<button
onClick={save}
style={ui.buttonPrimary}
disabled={saving}
>

Salvar

</button>

</div>

</section>
</main>
</>
)

}
