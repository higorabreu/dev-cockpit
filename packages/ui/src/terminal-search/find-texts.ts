import type { Translator } from '@dck/core'
import type { FindTexts } from './find-bar.ts'

// The terminal's find bar speaks as the editor's does, from the same entries where the words are the same
export const findTexts = (i18n: Pick<Translator, 't' | 'plural'>): FindTexts => ({
  find: i18n.t('terminal.find'),
  next: i18n.t('files.search.next'),
  previous: i18n.t('files.search.previous'),
  matchCase: i18n.t('files.search.case'),
  close: i18n.t('files.search.close'),
  none: i18n.t('files.search.none'),
  count: (current, total, more) =>
    i18n.t(more ? 'files.search.countMany' : 'files.search.count', { current, total }),
  total: (total, more) =>
    more ? i18n.t('terminal.find.many', { total }) : i18n.plural('terminal.find.results', total),
})
