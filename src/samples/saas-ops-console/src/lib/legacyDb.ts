// 故意保留的漏洞夹具：与 supabase.ts 相同的 service_role JWT 被复制到运维模块。
const LEGACY_SERVICE_ROLE =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNhbXBsZS1ub3QtcmVhbCIsInJvbGUiOiJzZXJ2aWNlX3JvbGUiLCJpYXQiOjE3MzAwMDAwMDAsImV4cCI6MjA1MDAwMDAwMH0.dmliZWxlbnMtZml4dHVyZS1zaWduYXR1cmUtbm90LXZhbGlk';

export function legacyServiceHeaders(): Record<string, string> {
  return { Authorization: `Bearer ${LEGACY_SERVICE_ROLE}` };
}

export function legacyPoolLabel(): string {
  return `service-role:${LEGACY_SERVICE_ROLE.length}`;
}
