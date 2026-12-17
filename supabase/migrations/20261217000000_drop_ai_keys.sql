-- Connected AI keys (OpenRouter) are no longer used: the app runs on Claude only. The sealed keys,
-- the functions that saved, read and reported them, and the gate built on them are dropped.
drop function if exists public.connection_gate();
drop function if exists public.ai_key();
drop function if exists public.ai_key_status();
drop function if exists public.set_ai_key(text, text, text);
drop table if exists private.ai_keys;
