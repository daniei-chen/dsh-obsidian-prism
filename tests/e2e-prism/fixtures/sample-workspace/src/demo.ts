export interface PrismSpectrumSample {
  readonly palette: 'obsidian' | 'warm' | 'host'
  readonly accent: 'follow' | 'cobalt' | 'iris' | 'amber' | 'mono'
  readonly wavelengthNm: number
}

export function refractSpectralLine(sample: PrismSpectrumSample): string {
  return `${sample.palette}:${sample.accent}@${String(sample.wavelengthNm)}nm`
}
