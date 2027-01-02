// Waits for words on the page that a test copy of the Android app is showing.
// Usage: adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>, then read-screen.mjs <words>...
const wanted = process.argv.slice(2)
const read = async () => {
  const [page] = await (await fetch('http://localhost:9333/json')).json()
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((open, fail) => { socket.onopen = open; socket.onerror = () => fail(new Error('no answer from the page')) })
  const text = await new Promise(answer => {
    socket.onmessage = message => answer(JSON.parse(message.data).result?.result?.value ?? '')
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.body.innerText' } }))
  })
  socket.close()
  return { url: page.url, text }
}
let seen, problem
for (let tries = 0; tries < 15; tries++) {
  try { seen = await read(); problem = null } catch (error) { problem = error.message }
  if (seen && wanted.every(words => seen.text.includes(words))) {
    for (const words of wanted) console.log(`ok   with no signal it shows ${words}`)
    process.exit()
  }
  await new Promise(wait => setTimeout(wait, 2000))
}
console.log('FAIL the page shows', JSON.stringify(seen), problem ?? '')
process.exit(1)
