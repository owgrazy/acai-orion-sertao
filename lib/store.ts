import { supabase } from "./supabaseClient"
import { DEFAULT_STORE_SLUG } from "./store-client"

export async function isStoreOpen(storeSlug = DEFAULT_STORE_SLUG){

const {data,error}=await supabase.rpc("get_store_settings_public", { p_slug: storeSlug })

if(error || !data) return true

const settings = Array.isArray(data) ? data[0] : data
if(!settings) return true

if(settings.force_closed) return false

const now=new Date()

const current=now.getHours()*60+now.getMinutes()

const [oh,om]=String(settings.open_time || "00:00").split(":").map(Number)
const [ch,cm]=String(settings.close_time || "23:59").split(":").map(Number)

const open=oh*60+om
const close=ch*60+cm

return current>=open && current<=close

}
