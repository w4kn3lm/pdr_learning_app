/**
 * Налаштування хмарної синхронізації через Supabase (безкоштовний тариф).
 * Інструкція з підключення знаходиться у файлі CLOUD_SYNC_SETUP.md.
 *
 * Де взяти ці значення:
 *   Supabase Dashboard -> Project Settings -> API
 *   - SUPABASE_URL       = Project URL (наприклад, "https://xyzcompany.supabase.co")
 *   - SUPABASE_ANON_KEY  = Project API keys -> anon public
 *
 * Це публічні клієнтські ключі — безпека даних гарантується політиками RLS
 * з файлу supabase_setup.sql (кожен користувач бачить лише свій прогрес).
 */

export const SUPABASE_URL = '';
export const SUPABASE_ANON_KEY = '';
