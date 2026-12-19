# Persian-first interface guidelines

For Persian-facing screens, use RTL layout and Persian labels, digits and validation messages. Accept Persian, Arabic-Indic and Latin digits for numeric entry; handle decimal and grouping separators unambiguously and test invalid inputs. Show monetary units and distinguish unknown values from zero. Avoid relying on browser-native English validation messages.

Display and enter dates in the Solar Hijri calendar for Persian-facing workflows, with the applicable time zone and conversion tested at calendar boundaries. Store unambiguous canonical dates/times for interoperability, but do not display an untranslated Gregorian date as the only option. Test RTL, mobile keyboard, screen readers and multiple viewport sizes.

These are forward-looking guidelines, not a claim that all existing screens have been localized or audited. The synthetic financial report has no transaction dates, so it does not currently offer a date filter. Real financial totals and permissions must come from authoritative scoped server-side systems; the local prototype is not such a system.
