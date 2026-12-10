export default function PreferenceIcon({ kind }: { kind: string }) {
  const paths: Record<string, string> = {
    code: 'M8 8l-4 4 4 4m8-8 4 4-4 4M13 5l-2 14',
    chart: 'M4 20V10m5 10V6m5 14v-9m5 9V3M3 7l6-4 5 3 6-4',
    tools: 'M5 20l7-7m0 0 7-7M4 5l3-2 4 4-2 3-5-5m9 9 6 6 2-2-6-6',
    shield: 'M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3m0 4v9m-4-5h8',
    palette:
      'M12 3a9 9 0 1 0 0 18c3 0 2-3 4-4 4-1 5-3 5-5a9 9 0 0 0-9-9M7 9h.1M11 6h.1M16 8h.1M6 14h.1',
    balance: 'M12 3v18M5 21h14M4 6h16M5 6l-4 8h8L5 6m14 0-4 8h8l-4-8',
    leaf: 'M20 3C8 2 2 7 5 15s13 7 15-12M4 21l12-12',
    infinity: 'M12 12C7 3 2 7 2 12s5 9 10 0c5-9 10-5 10 0s-5 9-10 0',
    tag: 'M3 4h8l10 10-7 7L3 10V4zM7 8h.01',
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[kind] ?? paths.code} />
    </svg>
  )
}
