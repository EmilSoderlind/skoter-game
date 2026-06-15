# Fjällspår

Ett top-down snöskoterspel byggt som en statisk webbplats. Kör med piltangenterna och lämna permanenta spår i snön.

## Kör lokalt

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Öppna `http://127.0.0.1:4173`.

## Publicera på Netlify

Projektet är en statisk webbplats och kräver inget byggkommando.

### Netlify Drop

1. Gå till [Netlify Drop](https://app.netlify.com/drop).
2. Dra projektmappen `skoter-game` till sidan.

### Git-import

1. Lägg projektet i ett GitHub-repository.
2. Välj **Add new project → Import an existing project** i Netlify.
3. Välj repositoryt. Netlify läser automatiskt `netlify.toml`.

Netlify-inställningar:

- Build command: lämnas tomt
- Publish directory: `.`
# skoter-game
