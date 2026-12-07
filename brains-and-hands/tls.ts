// TLS for links that use TLS in production: a local test CA and one server certificate for 127.0.0.1, localhost and
// host.docker.internal (how a container reaches this machine), made once with openssl in .cache/tls. Clients trust
// the CA; nothing is added to the system's trust store.

import { mkdir } from "node:fs/promises"

export const tlsFolder = `${import.meta.dir}/.cache/tls`

export type Tls = { ca: string; cert: string; key: string; caPath: string }

export const testTls = async (): Promise<Tls> => {
  const paths = { ca: `${tlsFolder}/ca.pem`, cert: `${tlsFolder}/server.pem`, key: `${tlsFolder}/server.key` }
  if (!(await Bun.file(paths.cert).exists())) {
    await mkdir(tlsFolder, { recursive: true })
    const cwd = tlsFolder
    await Bun.$`openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj /CN=brains-hands-test-ca -keyout ca.key -out ca.pem`.cwd(cwd).quiet()
    await Bun.$`openssl req -newkey rsa:2048 -nodes -subj /CN=localhost -keyout server.key -out server.csr`.cwd(cwd).quiet()
    await Bun.write(`${tlsFolder}/server.ext`, "subjectAltName=IP:127.0.0.1,DNS:localhost,DNS:host.docker.internal\nextendedKeyUsage=serverAuth\n")
    await Bun.$`openssl x509 -req -in server.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 365 -extfile server.ext -out server.pem`.cwd(cwd).quiet()
  }
  return { ca: await Bun.file(paths.ca).text(), cert: await Bun.file(paths.cert).text(), key: await Bun.file(paths.key).text(), caPath: paths.ca }
}

/** A fetch that trusts the test CA. */
export const trustingFetch = (tls: Tls | undefined): typeof fetch =>
  Object.assign((input: RequestInfo | URL, init?: RequestInit) => fetch(input, tls ? { ...init, tls: { ca: [tls.ca] } } : init), { preconnect: fetch.preconnect })
