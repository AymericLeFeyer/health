# Health

Tableau de bord personnel pour se rendre compte de son (manque de) mouvement :

- **Bague Ultrahuman Ring Air** : pas, indice de mouvement, minutes actives, inactivité, sommeil (score, phases, hypnogramme, horaires), récupération, VFC, FC au repos, SpO2, température, VO2 max, et les états/tendances que calcule la bague.
- **Home Assistant** : temps passé hors de chez soi à partir d'une entité `person` (calendrier façon « git graph », frises horaires, séries de jours sans sortir).
- **Alimentation** : repas planifiés dans Bonap (lus dans Mealie, kcal par portion du tag `calorie-N`, taille de portion P / N / G modifiable depuis Health), encas sucrés / salés et boissons (Holy Energy, café, Holy Hydration, sodas) ajoutés en deux gestes avec des valeurs génériques ; effet sur la nuit suivante (caféine après 14 h, grignotage après 21 h, sodas, journée ou dîner copieux) et, nuit par nuit, une phrase qui dit si elle était moins bonne et ce qui peut l’expliquer (caféine encore active au coucher, demi-vie ~5 h).
- **Poids** saisi à la main, IMC, rappel de pesée (bandeau, notification push, notification Home Assistant).
- **PWA** installable : notifications push (rappel de pesée, rappel du soir si l'objectif « dehors » n'est pas atteint). Sur iPhone, ajouter Health à l'écran d'accueil puis activer les notifications dans Réglages ; il faut une adresse en https.
- **Corrélations** entre toutes les mesures (Pearson), avec décalage « activité du jour → nuit suivante ».
- **Analyses Claude** avec un prompt système réglable ; les chiffres envoyés sont consultables avant l'envoi.

- **Résumés** en une phrase : récap « En bref » du Contrôle en cartes rouge / jaune / vert (nuit, récupération, activité, sorties, alimentation) : au survol, la zone s’ouvre sur le scan corporel ; au clic, elle reste ouverte, et le résumé détaillé de chaque module sous son sélecteur de jour, comparé à tes habitudes et à l’effet observé sur tes nuits suivantes.

Interface façon salle de contrôle, pensée pour ordinateur et téléphone. Au centre, un scan corporel 3D holographique (three.js) : chaque partie du corps porte ses données (tête = sommeil, cœur, ventre = alimentation, bague au doigt, jambes = mouvement, pieds = pas et sorties, socle = balance) ; survoler une étiquette ou le corps allume la zone, un clic ouvre son détail, et le corps glisse de côté pour rester visible. Les indices du jour ajoutent Pas, Dehors et Alimentation, calculés par rapport à tes habitudes : 50 = une journée comme d’habitude, le double ≈ 87 ; chaque encas coûte 10 points à l’indice d’alimentation.

## Lancer en local

```bash
npm install
npm run build
npm start            # http://127.0.0.1:3000
```

Développement : `npm run dev` (serveur) et `npm run dev:web` (interface Vite avec rechargement).

Les jetons (Ultrahuman, Home Assistant, Claude) se saisissent dans **Réglages** et restent dans la base SQLite (`data/move.db`), jamais dans le dépôt.

## Déploiement

L'app n'a pas d'authentification : elle doit rester derrière le réseau local ou un VPN.

Chaque push sur `main` lance `.github/workflows/release.yml` : typecheck, tests, puis image `ghcr.io/aymericlefeyer/health`. La stack Dockhand `health` utilise `docker-compose.yml` ; variables :

| Variable | Rôle |
| --- | --- |
| `WEB_PORT` | port exposé |
| `PUBLIC_URL` | adresse publique, si l'app est servie sous un autre nom d'hôte |
| `UH_TOKEN`, `HA_URL`, `HA_TOKEN`, `HA_PERSON`, `ANTHROPIC_API_KEY`, `MEALIE_URL`, `MEALIE_TOKEN` | facultatif, l'emportent sur les réglages |

## Notes

- L'API Ultrahuman (`partner.ultrahuman.com/api/v1/partner/daily_metrics`) limite les plages à 7 jours ; Health remonte l'historique une fois, puis synchronise les 7 derniers jours toutes les 30 min.
- L'API ne fournit pas les recommandations textuelles de l'application ; Health affiche les états des contributeurs et les tendances.
- Mealie : Health relit les repas planifiés toutes les 30 min (un an la première fois, puis les 45 derniers jours) ; il n'écrit que le marqueur de taille de portion `[p:small|large]` dans la note du repas, comme Bonap. Une prise notée avant 5 h compte pour la veille.
- Home Assistant ne garde que quelques jours d'historique : Health relève la présence toutes les 10 min et la conserve.
