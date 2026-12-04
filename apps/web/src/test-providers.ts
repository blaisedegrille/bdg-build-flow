import '@angular/localize/init';
import { registerLocaleData } from '@angular/common';
import localeHu from '@angular/common/locales/hu';
import type { EnvironmentProviders, Provider } from '@angular/core';
import { LOCALE_ID } from '@angular/core';

registerLocaleData(localeHu);

const providers: (Provider | EnvironmentProviders)[] = [{ provide: LOCALE_ID, useValue: 'hu' }];
export default providers;
