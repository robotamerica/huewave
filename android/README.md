# huewave for android

The app is the studio and the blog in one shell. GitHub Actions builds it, the same way as ghost.

## once: add the signing key

Reuse the key you made for ghost, so updates install over each other:

```zsh
base64 -i ~/Projects/ghost-signing.keystore | gh secret set DEBUG_KEYSTORE_B64 -R robotamerica/huewave
```

Change the path if your key lives somewhere else.

## each build

Push a change to the studio, engine, or `android/`, or run it by hand:

```zsh
gh workflow run android -R robotamerica/huewave
```

The APK lands in the `nightly` release as `huewave.apk`. Posting a colour only changes `data.json`, so it doesn't trigger a build.
