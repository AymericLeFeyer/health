<div align="center">

<img src="web/public/health.svg" alt="" width="72" />

# Health

**Rends-toi compte de ton (manque de) mouvement.**<br/>
Bague connectée, sorties, sommeil, alimentation et poids sur un seul tableau de bord, comparés à tes habitudes.

[![Image Docker](https://github.com/aymericlefeyer/health/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/aymericlefeyer/health/actions/workflows/release.yml)
![Node ≥ 24](https://img.shields.io/badge/node-%E2%89%A5%2024-417e38?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-2b4593?logo=typescript&logoColor=white)
![Auto-hébergé](https://img.shields.io/badge/auto--h%C3%A9berg%C3%A9-SQLite%20%2B%20Docker-2f7a4d?logo=docker&logoColor=white)
[![Vibe Design](https://img.shields.io/badge/Vibe%20Design-1.9.0-0ea5e9)](https://github.com/AymericLeFeyer/vibe-design)

<br/>

<img src=".github/assets/controle.png" alt="Centre de contrôle : scan corporel 3D avec les données de la journée, récap « En bref » et indices du jour" width="900" />

<sub>Captures prises sur des données fictives (<code>npm run screenshots</code>).</sub>

</div>

## Ce que ça fait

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

## Aperçu

<table>
<tr>
<td width="50%"><img src=".github/assets/sommeil.png" alt="Sommeil : verdict de la nuit, moyennes, écrans avant de dormir et hypnogramme" /></td>
<td width="50%"><img src=".github/assets/activite.png" alt="Activité : pas de la journée heure par heure, moyennes et pas par jour" /></td>
</tr>
<tr>
<td><img src=".github/assets/sorties.png" alt="Sorties : temps dehors du jour, séries et calendrier façon git graph" /></td>
<td><img src=".github/assets/controle-clair.png" alt="Centre de contrôle en thème clair" /></td>
</tr>
<tr>
<td><img src=".github/assets/alimentation.png" alt="Alimentation : repas planifiés dans Bonap, encas et boissons, effet sur la nuit suivante" /></td>
<td><img src=".github/assets/poids.png" alt="Poids : nouvelle pesée, IMC, objectif et courbe" /></td>
</tr>
</table>

<table>
<tr>
<td width="33%"><img src=".github/assets/mobile-controle.png" alt="Centre de contrôle sur téléphone" /></td>
<td valign="top">

### Sur téléphone

Le scan corporel passe en tête, les étiquettes se resserrent autour du corps et la navigation descend en bas de l’écran. Health s’installe comme une app (PWA) et envoie ses rappels en notification.

</td>
</tr>
</table>

## Lancer en local

```bash
npm install
npm run build
npm start            # http://127.0.0.1:3000
```

Captures du README : `npm run screenshots` crée une base de démonstration fictive dans un dossier temporaire (`server/seed.ts`, 6 mois de bague, sorties, repas, pesées et temps d’écran), lance le serveur sans synchro ni appel extérieur et photographie les pages avec Playwright dans `.github/assets/`.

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
