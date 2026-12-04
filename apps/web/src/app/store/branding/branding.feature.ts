import type { Branding } from '@buildflow/contracts';
import {
  createActionGroup,
  createFeature,
  createReducer,
  emptyProps,
  on,
  props,
} from '@ngrx/store';

export const BrandingActions = createActionGroup({
  source: 'Branding',
  events: {
    Load: emptyProps(),
    Loaded: props<{ branding: Branding }>(),
    'Load Failed': emptyProps(),
  },
});

/** Shown until the company's own branding arrives (or if it cannot be loaded). */
export const DEFAULT_BRANDING: Branding = {
  name: 'BuildFlow',
  primaryColor: '#005cbb',
  secondaryColor: null,
  accentColor: null,
  defaultTheme: 'system',
  loginTagline: null,
  logoUrl: null,
};

export const brandingFeature = createFeature({
  name: 'branding',
  reducer: createReducer(
    { branding: DEFAULT_BRANDING, loaded: false },
    on(BrandingActions.loaded, (_, { branding }) => ({ branding, loaded: true })),
    on(BrandingActions.loadFailed, (state) => ({ ...state, loaded: true })),
  ),
});

export const { selectBranding } = brandingFeature;
