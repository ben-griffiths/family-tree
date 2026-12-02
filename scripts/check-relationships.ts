/**
 * Relationship wording check. Builds the model from the plaintext public
 * tree (kept outside git) and from small synthetic fixtures, then asserts the
 * wording describeRelationship gives from several centred people.
 *
 * Usage: npm run check-relationships [-- --tree ../family-tree-private/tree.json]
 * Prints names and relationship wording only; never prints contact details or secrets.
 */
import { readFileSync, existsSync } from 'node:fs'
import { buildModel, type Model } from '../src/data/model'
import type { RawPerson, RawRelationship, RawTree } from '../src/data/types'
import { describeRelationship, relationshipText } from '../src/data/relationship'

const arg = process.argv.indexOf('--tree')
const treePath = arg > 0 ? process.argv[arg + 1] : '../family-tree-private/tree.json'

let pass = 0
let fail = 0
function expect(model: Model, from: string, to: string, want: string | RegExp, tag = '') {
  for (const id of [from, to]) if (!model.people.has(id)) throw new Error(`${tag}unknown person ${id}`)
  const got = relationshipText(describeRelationship(model, from, to))
  const ok = typeof want === 'string' ? got === want : want.test(got)
  const line = `${tag}${model.people.get(to)!.name} to ${model.people.get(from)!.name}: "${got}"`
  if (ok) {
    pass++
    console.log(`  ok   ${line}`)
  } else {
    fail++
    console.log(`  FAIL ${line}, expected ${want}`)
  }
}

/* ---------------- Synthetic fixture ---------------- */
function fixture(): RawTree {
  const people: RawPerson[] = []
  const rels: RawRelationship[] = []
  const person = (id: string, label: string, generation = 0) =>
    people.push({ id, living: false, privacy: 'public', names: [{ type: 'preferred', given: id, display: id }], generation, relationshipToFocus: label })
  const child = (parents: string[], kid: string, confidence: RawRelationship['confidence'] = 'proven_certificate') =>
    rels.push({
      id: `pc-${kid}`,
      type: 'parent_child',
      kind: 'biological',
      confidence,
      participants: [...parents.map((p) => ({ personId: p, role: 'parent' })), { personId: kid, role: 'child' }],
    })
  const couple = (a: string, b: string, kind = 'marriage') =>
    rels.push({ id: `pp-${a}-${b}`, type: 'partnership', kind, confidence: 'proven_certificate', participants: [{ personId: a, role: 'partner' }, { personId: b, role: 'partner' }] })
  // gp + gm -> dad, uncle; dad + mum -> me, sis; dad + other -> half; uncle -> cousin -> cousin-kid
  person('gp', 'grandfather', -2); person('gm', 'grandmother', -2)
  person('dad', 'father', -1); person('mum', 'mother', -1); person('other', 'stepmother', -1)
  person('uncle', 'uncle', -1); person('aunt-in-law', "uncle's wife", -1)
  person('me', 'self'); person('sis', 'sister'); person('half', 'half-brother')
  person('cousin', 'cousin'); person('cousin-kid', 'cousin', 1); person('stranger', '')
  person('pal', ''); person('pal-mum', 'mother', -1)
  person('lonely', '', -3); person('sis-kid', '', 1)
  couple('gp', 'gm'); couple('dad', 'mum', 'separated'); couple('dad', 'other'); couple('uncle', 'aunt-in-law')
  couple('me', 'pal', 'partner')
  child(['gp', 'gm'], 'dad'); child(['gp', 'gm'], 'uncle')
  child(['dad', 'mum'], 'me'); child(['dad', 'mum'], 'sis'); child(['dad', 'other'], 'half', 'possible')
  child(['uncle', 'aunt-in-law'], 'cousin'); child(['cousin'], 'cousin-kid'); child(['pal-mum'], 'pal'); child(['sis'], 'sis-kid')
  return {
    schemaVersion: 1, generatedAt: '', title: 'Fixture', focusPersonId: 'me',
    people, relationships: rels, events: [], sources: [], citations: [],
  }
}

console.log('Fixture')
const fx = buildModel(fixture())
const F = 'fixture: '
expect(fx, 'me', 'gp', 'grandfather', F)
expect(fx, 'gp', 'me', 'grandson', F)
expect(fx, 'me', 'sis', 'sister', F)
expect(fx, 'me', 'half', 'half-brother (possible link)', F)
expect(fx, 'me', 'uncle', 'uncle', F)
expect(fx, 'me', 'aunt-in-law', "uncle's wife", F)
expect(fx, 'me', 'cousin', 'first cousin', F)
expect(fx, 'me', 'cousin-kid', 'first cousin once removed', F)
expect(fx, 'cousin-kid', 'me', 'first cousin once removed', F)
expect(fx, 'me', 'other', 'stepmother', F)
expect(fx, 'dad', 'mum', 'former partner', F)
expect(fx, 'me', 'pal', 'partner', F)
expect(fx, 'me', 'pal-mum', "partner's mother", F)
expect(fx, 'pal', 'sis', "partner's sister", F)
expect(fx, 'mum', 'other', "former partner's wife", F)
expect(fx, 'me', 'stranger', 'no family link recorded', F)
expect(fx, 'me', 'sis-kid', 'niece or nephew', F)
expect(fx, 'sis-kid', 'uncle', 'great-uncle', F)
expect(fx, 'uncle', 'sis-kid', 'great-niece or nephew', F)

/* ---------------- Real tree ---------------- */
if (!existsSync(treePath)) {
  console.log(`\nNo plaintext tree at ${treePath}; real-tree checks skipped.`)
} else {
  const model = buildModel(JSON.parse(readFileSync(treePath, 'utf8')) as RawTree)
  const BEN = 'ben-griffiths', SUE = 'sue-griffiths'
  console.log('\nCentred on Ben')
  expect(model, BEN, SUE, 'mother')
  expect(model, BEN, 'ian-p-griffiths', 'father')
  expect(model, BEN, 'kay-a-fruin', 'grandmother')
  expect(model, BEN, 'elijah-griffiths', /^2× great-grandfather/)
  expect(model, BEN, 'samuel-scoulding', /^half 2× great-granduncle/)
  expect(model, BEN, 'henry-c-scoulding', /^2× great-grandfather/)
  expect(model, BEN, 'lee-griffiths', /^half-brother/)
  expect(model, BEN, 'emma-griffiths', /^half-sister/)
  expect(model, BEN, 'hollie', /^half-niece/)
  expect(model, BEN, 'will-savage', /^half-sister's former partner/)
  expect(model, BEN, 'dom', /^half-sister's partner/)
  expect(model, BEN, 'lorraine-williamson', /^aunt/)
  expect(model, BEN, 'jimmy-lazarou', /^aunt's husband/)
  expect(model, BEN, 'annie-lazarou', /^first cousin/)
  expect(model, BEN, 'adam-lazarou', /^first cousin/)
  expect(model, BEN, 'alina-senen', 'partner')
  expect(model, BEN, 'amalina-shaida-senen', "partner's sister")
  expect(model, BEN, 'dawn-williamson', /^grandfather's wife/)
  expect(model, BEN, 'emma-gaunt-line', /^first cousin once removed/)
  expect(model, BEN, 'brian-h-d-eitel', /^great-uncle/)
  expect(model, BEN, 'william-griffiths-1828', /^3× great-granduncle/)

  console.log('\nCentred on Sue')
  expect(model, SUE, BEN, 'son')
  expect(model, SUE, 'kay-a-fruin', 'mother')
  expect(model, SUE, 'samuel-scoulding', /^half great-granduncle/)
  expect(model, SUE, 'henry-c-scoulding', /^great-grandfather/)
  expect(model, SUE, 'lorraine-williamson', /^sister/)
  expect(model, SUE, 'jimmy-lazarou', /^brother-in-law/)
  expect(model, SUE, 'annie-lazarou', /^niece/)
  expect(model, SUE, 'adam-lazarou', /^nephew/)
  expect(model, SUE, 'dawn-williamson', /^stepmother/)
  expect(model, SUE, 'alina-senen', /^son's partner/)
  expect(model, SUE, 'elijah-griffiths', /^(husband's|linked through marriage)/)

  console.log('\nCentred on Alina')
  expect(model, 'alina-senen', BEN, 'partner')
  expect(model, 'alina-senen', 'amalina-shaida-senen', 'sister')
  expect(model, 'alina-senen', SUE, "partner's mother")
  expect(model, 'alina-senen', 'lee-griffiths', /^partner's half-brother/)

  console.log('\nCentred on Elijah')
  expect(model, 'elijah-griffiths', BEN, /^2× great-grandson/)
  expect(model, 'elijah-griffiths', 'william-griffiths-1828', /^(brother|uncle|father|half-brother|first cousin)/)

  console.log('\nCentred on Kay')
  expect(model, 'kay-a-fruin', BEN, 'grandson')
  expect(model, 'kay-a-fruin', SUE, 'daughter')
  expect(model, 'kay-a-fruin', 'barbara-m-scoulding', /^mother/)
  expect(model, 'kay-a-fruin', 'samuel-scoulding', /^half great-uncle/)
  expect(model, 'kay-a-fruin', 'annie-lazarou', /^granddaughter/)
  expect(model, 'kay-a-fruin', 'jimmy-lazarou', /^son-in-law/)

  console.log('\nEmma, Will and Dom')
  expect(model, 'emma-griffiths', 'will-savage', /^former partner/)
  expect(model, 'emma-griffiths', 'dom', /^partner/)
  expect(model, 'emma-griffiths', 'hollie', /^daughter/)
  expect(model, 'will-savage', 'hollie', /^daughter/)
  expect(model, 'dom', 'hollie', /^partner's daughter/)
  expect(model, 'hollie', 'dom', /^mother's partner/)
  expect(model, 'hollie', BEN, /^half-uncle/)

  console.log('\nLorraine, Jimmy, Annie and Adam')
  expect(model, 'lorraine-williamson', 'jimmy-lazarou', /^husband/)
  expect(model, 'jimmy-lazarou', 'lorraine-williamson', /^wife/)
  expect(model, 'jimmy-lazarou', SUE, /^sister-in-law/)
  expect(model, 'annie-lazarou', 'adam-lazarou', /^brother/)
  expect(model, 'adam-lazarou', 'annie-lazarou', /^sister/)
  expect(model, 'annie-lazarou', BEN, /^first cousin/)
  expect(model, 'annie-lazarou', SUE, /^aunt/)

  // --compare: list the computed wording from Ben beside the stored label, for review.
  if (process.argv.includes('--compare')) {
    console.log('\nComputed from Ben | stored label')
    for (const p of model.list) console.log(`  ${p.name}: ${relationshipText(describeRelationship(model, BEN, p.id))} | ${p.relationshipToBen}`)
  }

  // Every pair from the people checked above must produce some wording.
  let blank = 0
  for (const from of [BEN, SUE, 'alina-senen', 'elijah-griffiths', 'kay-a-fruin'])
    for (const p of model.people.values()) if (p.id !== from && !describeRelationship(model, from, p.id).label) blank++
  if (blank) {
    fail++
    console.log(`  FAIL ${blank} people with no wording at all`)
  } else pass++
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
