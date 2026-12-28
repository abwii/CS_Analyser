/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string
  readonly VITE_LEGAL_PUBLISHER?: string
  readonly VITE_LEGAL_CONTACT_EMAIL?: string
  readonly VITE_LEGAL_HOST?: string
  readonly VITE_LEGAL_DATA_COUNTRY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
