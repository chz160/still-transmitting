import { test } from '@playwright/test';
import { fromEveryPlace } from '../helpers/cave-views.ts';
import { ON_ISLAND } from '../helpers/page.ts';

/** The rest of cave-views.spec.ts. */

test.use(ON_ISLAND);
test.setTimeout(240_000);

fromEveryPlace(['choir']);
