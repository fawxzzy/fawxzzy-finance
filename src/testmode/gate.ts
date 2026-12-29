// Test mode is for Claude and testers, never for real users. It needs BOTH:
//   1. a build that allows it (a dev build, or a build made with VITE_TEST_MODE=1; a production build
//      has neither, so the test-mode code is not even in its bundle), or a tester the app already knows, and
//   2. the page asked for it with ?test=1 (or ?testmode).
// Nothing in the normal UI sets or links to that query, and test mode never reads or writes saved data.
import { SAMPLE_PRESETS, isValidIsoDate, type IsoDate, type SamplePreset } from '../domain';

export interface TestModeRequest {
  /** `import.meta.env.DEV` */
  dev: boolean;
  /** `import.meta.env.VITE_TEST_MODE` */
  buildFlag: string | undefined;
  /** `location.search` */
  search: string;
  /** Reserved for a later lane: a signed-in account on the tester list. */
  testerOk?: boolean;
}

export function askedForTestMode(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.get('test') === '1' || params.has('testmode');
}

export function testModeAllowed(request: TestModeRequest): boolean {
  const buildAllows = request.dev || request.buildFlag === '1' || request.testerOk === true;
  return buildAllows && askedForTestMode(request.search);
}

export interface TestParams {
  today?: IsoDate;
  preset?: SamplePreset;
}

/** `?test=1&today=2027-01-20&sample=busy` starts test mode at a date with a sample preset. */
export function parseTestParams(search: string): TestParams {
  const params = new URLSearchParams(search);
  const today = params.get('today');
  const sample = params.get('sample');
  const preset = SAMPLE_PRESETS.find((candidate) => candidate === sample);
  return {
    ...(today && isValidIsoDate(today) ? { today } : {}),
    ...(preset ? { preset } : {}),
  };
}
