if (typeof (globalThis as any).describe === 'undefined') {
  (globalThis as any).describe = (_name: string, fn: () => void) => fn();
}
if (typeof (globalThis as any).it === 'undefined') {
  (globalThis as any).it = (_name: string, fn: () => void | Promise<void>) => fn();
}
if (typeof (globalThis as any).test === 'undefined') {
  (globalThis as any).test = (globalThis as any).it;
}
