const PROFILE_URL = /steamcommunity\.com\/profiles\/(\d{17})/

/** Reads a SteamID64 typed as is or inside a Steam profile URL. */
export function parseSteamId(input: string): string | null {
  const text = input.trim()
  if (/^\d{17}$/.test(text)) {
    return text
  }
  return text.match(PROFILE_URL)?.[1] ?? null
}

/** Splits a list typed by hand, keeping apart what is not a SteamID64. */
export function parseSteamIds(text: string): { ids: string[]; invalid: string[] } {
  const ids = new Set<string>()
  const invalid: string[] = []
  for (const part of text.split(/[\s,;]+/).filter(Boolean)) {
    const id = parseSteamId(part)
    if (id) {
      ids.add(id)
    } else {
      invalid.push(part)
    }
  }
  return { ids: [...ids], invalid }
}
