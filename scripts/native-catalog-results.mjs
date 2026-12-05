// The native Jest job must run an output assertion identified by each supported preset name.
function missingPresetResults(names, assertions) {
  const observed = new Set(assertions.filter(({ status, numPassingAsserts }) => status === 'passed' && numPassingAsserts > 0)
    .flatMap(({ title }) => /^\[preset ([^\]]+)\]/.exec(title)?.[1].split(',') ?? [])
    .map(fx => fx.trim().split(/\s/, 1)[0]))
  return names.filter(name => !observed.has(name))
}

export default function checkCatalog(results) {
  const assertions = results.testResults.flatMap(suite => suite.testResults)
  const inventory = assertions.filter(({ status }) => status === 'passed')
    .map(({ title }) => /^\[native-catalog ([^\]]+)\]/.exec(title)?.[1]).find(Boolean)
  if (!inventory) {
    // Focused Jest runs need no catalog. The coverage job must always check it.
    if (results.coverageMap) throw new Error('Native catalog inventory did not pass')
    return results
  }
  const missing = missingPresetResults(inventory.split(','), assertions)
  if (missing.length) throw new Error(`Native presets without a passing output assertion: ${missing.join(', ')}`)
  return results
}
