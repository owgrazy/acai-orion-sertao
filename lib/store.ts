import { supabase } from "./supabaseClient"
import { DEFAULT_STORE_SLUG } from "./store-client"

export async function isStoreOpen(storeSlug = DEFAULT_STORE_SLUG){

const {data,error}=await supabase.rpc("get_store_settings_public", { p_slug: storeSlug })

if(error || !data) return false

const settings = Array.isArray(data) ? data[0] : data
if(!settings) return false

if(settings.force_closed) return false

const now=new Date()
const timezone=typeof settings.timezone === "string" ? settings.timezone : "America/Fortaleza"
const parts=new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now)
const current=Number(parts.find((part) => part.type === "hour")?.value || 0)*60+Number(parts.find((part) => part.type === "minute")?.value || 0)

const [oh,om]=String(settings.open_time || "00:00").split(":").map(Number)
const [ch,cm]=String(settings.close_time || "23:59").split(":").map(Number)

const open=oh*60+om
const close=ch*60+cm

if (open === close) return true
return open < close ? current >= open && current <= close : current >= open || current <= close

}
