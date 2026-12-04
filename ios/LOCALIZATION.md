The native app uses bundled Apple strings tables. The same catalog drives onboarding and Settings. Language names come from Foundation and can be searched by native name, translated name, or identifier. Language selection and layout direction work offline.

Arabic is the source language. English provides the seed terminology for translations. Additional static UI strings were prepared with Helsinki-NLP/opus-mt-en-mul and facebook/m2m100_418M. High-traffic terms in several locales have editorial overrides. These are machine-assisted translations. Unusable outputs fall back to English. Provider titles and user-entered values keep their original text.

Model references:
- https://huggingface.co/Helsinki-NLP/opus-mt-en-mul
- https://huggingface.co/facebook/m2m100_418M

Each localization lives in Resources/<language>.lproj/Localizable.strings. Keep the same Arabic keys in each table when editing terminology.
