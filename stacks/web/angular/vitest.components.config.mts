// ng test (the Angular unit-test builder) runs the component tests with Vitest; one worker keeps slow CI machines
// within Vitest's worker start time.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { pool: 'threads', maxWorkers: 1 },
});
