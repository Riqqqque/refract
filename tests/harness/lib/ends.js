// Lets a file of tests end when its tests have. A test that fails before it has closed its server or its connection keeps the program
// going without end, and whoever waits for it as well.
//
//   node --import ./tests/harness/lib/ends.js --test <files>
//
// What is still open three seconds after the last test goes with the program. Node's own --test-force-exit does so at once, and on Windows
// a program that has just fetched something falls over then ("Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)"), with every test passed.
if (process.env.NODE_TEST_CONTEXT && /\.test\.[cm]?js$/.test(process.argv[1] ?? '')) {
  const { after } = await import('node:test')
  after(() => { setTimeout(() => process.exit(), 3000).unref() })
}
