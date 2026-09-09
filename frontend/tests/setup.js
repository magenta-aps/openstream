// Runs once per test file, before its imports are evaluated.
//
// Its only job is to make the jsdom window look like a served page, because
// src/assets/utils/constants.js throws on import when the server-injected
// context is absent. A test that needs a different context calls
// applyPageContext itself and re-imports the module under test — see the note
// in tests/helpers/pageContext.js.
import { applyPageContext } from "./helpers/pageContext.js";

applyPageContext();
