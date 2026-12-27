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

export const SUPABASE_URL = 'https://ueyipugvjxqiplddadzq.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVleWlwdWd2anhxaXBsZGRhZHpxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg0MDE5NjgsImV4cCI6MjExMzk3Nzk2OH0.Nuyfct44AmrwIfs4w8KBjoPQz9SvuIw7g1Sj_ikDfco';
