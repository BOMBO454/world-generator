import { projectLinkBytes } from './graph.js'

const db = new Promise((resolve, reject) => {
  const req = indexedDB.open('strata-v1', 1)
  req.onupgradeneeded = () => req.result.createObjectStore('projects')
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})

export async function saved() {
  const store = (await db).transaction('projects').objectStore('projects')
  return new Promise((resolve, reject) => {
    const req = store.get('last')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
export async function save(p) {
  const txn = (await db).transaction('projects', 'readwrite')
  txn.objectStore('projects').put(p, 'last')
  return new Promise((resolve, reject) => {
    txn.oncomplete = resolve
    txn.onabort = () => reject(txn.error)
  })
}
export function fromHash() {
  const value = new URLSearchParams(location.hash.slice(1)).get('project')
  if (!value) return null
  if (value.length > Math.ceil((projectLinkBytes * 4) / 3)) throw Error('Слишком длинная ссылка')
  const data = atob(value.replaceAll('-', '+').replaceAll('_', '/'))
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(data, (c) => c.charCodeAt(0))))
}
