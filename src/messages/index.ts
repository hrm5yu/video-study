import type { Locale } from '../i18n';
import { ja } from './ja';

/** 日本語のカタログから導いた型。ほかの言語は `: Messages` と注釈するので、キーの不足や余りは型エラーになる。 */
export type Messages = typeof ja;

export const messages: Record<Locale, Messages> = {ja, en: ja, zh: ja, ko: ja};
