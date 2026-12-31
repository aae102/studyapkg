# studyapkg

study anki decks in order and grow a garden. runs in the browser, matches medwniya.

**open it:** https://aae102.github.io/studyapkg/

## put it on github
1. upload every file in this folder to the top level of the `studyapkg` repository.
2. in settings > pages, choose "deploy from a branch", then `main` and `/ (root)`.
3. wait a minute or two, then open the link above.

## link phone + laptop
1. make a [fine-grained token](https://github.com/settings/personal-access-tokens/new). choose "only select repositories", pick `studyapkgpriv`, and set contents to "read and write".
2. in the app, open settings, paste the token, and tap "link this device". do this on each device.

never put the token, or a deck you don't want public, in this repository.

## big decks
- decks are read in small pieces, so multi-gigabyte files work if the browser has room for them.
- decks up to 400 mb sync whole. bigger ones sync their words and your progress. add the same file on the other device to get its pictures there.

includes fzstd (MIT), and the Nunito, Gowun Batang and DM Mono fonts (SIL Open Font License).
