/// <reference types="vite/client" />
/** True in dev and preview builds, false in production. */
declare const __PREVIEW__: boolean;
/** When this version was made. It goes into each save, and the later one is the greater one. */
declare const __BUILD__: string;
/** The beginning of the commit that this version was built from, for the settings page. See scripts/version.ts. Empty if that is not known. */
declare const __COMMIT__: string;
