# Guide d'utilisation — transporteur

L'administration web est accessible à l'URL de l'application, généralement `/`. Se connecter avec son identifiant et son mot de passe habituels : chaque identifiant est unique sur toute la plateforme, aucune information de transporteur n'est à saisir. Les menus dépendent du rôle, et les autorisations sont aussi vérifiées côté API.

## Mise en service

1. Créer les bus et leurs versements journaliers attendus.
2. Créer chaque ligne et ses repères dans l'ordre, puis valider le réseau.
3. Enregistrer le tarif applicable; un tarif prend effet à la date configurée.
4. Créer les comptes receveur : l'identifiant et le mot de passe initial sont tous deux générés automatiquement et affichés une seule fois à la création (identifiant du type `rec-adbso26`). Les noter et les transmettre par un canal privé — le titulaire du compte devra changer le mot de passe dès sa première connexion.
5. Créer les appareils, définir un préfixe unique par appareil (identifiant interne ; les tickets sont numérotés à partir du bus, pas de ce préfixe) et affecter l'appareil au receveur concerné.
6. Ouvrir un service avec bus, ligne, receveur, appareil et sens. Le service conserve un instantané de la ligne et du tarif.
7. Fournir l'URL de l'application Android et les instructions de connexion aux receveurs.

Les gestionnaires peuvent gérer les bus et lignes ainsi que les comptes receveur; seuls les transporteurs configurent les tarifs, appareils et rapports. Les contrôleurs disposent d'un accès en lecture aux ventes et rapports.

## Suivi quotidien

- Sur le tableau de bord, choisir les dates de début et de fin puis actualiser.
- Comparer les recettes nettes, les versements attendus et les écarts par bus.
- Consulter les détails par jour, ligne, bus et receveur, ainsi que les annulations par receveur.
- Exporter les ventes de la période au format CSV ou Excel pour rapprochement. Les ventes annulées sont identifiées avec leur motif, et portent `Comptée dans les recettes = NON`.
- Dans Ventes, filtrer la période, le bus, la ligne, le receveur ou le statut d'annulation. Examiner le détail du ticket avant toute annulation.
- Une annulation exige un motif et reste dans l'historique; elle n'est jamais comptée dans les recettes nettes.
- Consulter le Journal d'audit pour vérifier qui a créé/modifié une ressource, terminé un service ou annulé une vente.
- Dans « Rapports journaliers », consulter les instantanés figés que chaque receveur a produits en clôturant sa journée (tickets, total attendu, espèces comptées, écart), filtrables par bus et par receveur. Lecture seule : la clôture elle-même se fait uniquement depuis l'application receveur, et un rapport déjà figé n'est jamais recalculé. Une entrée `RAPPORT_ANOMALIE` au Journal d'audit signale qu'une vente d'un trajet déjà clôturé a été annulée après coup — un cas à vérifier manuellement avec le receveur concerné.

## Comptes et sécurité opérationnelle

Désactiver sans délai un compte ou appareil perdu/inutilisé. Réinitialiser le mot de passe via l'administration : un nouveau mot de passe est généré et affiché une seule fois, à transmettre immédiatement; le titulaire devra le changer à sa prochaine connexion. Ne pas partager les mots de passe dans les exports. Utiliser HTTPS. Les données affichées par les rapports et exports restent limitées au transporteur connecté.

Pour les procédures d'installation et de sauvegarde, voir [deploiement-et-sauvegardes.md](./deploiement-et-sauvegardes.md); pour la description des routes, voir [api.md](./api.md).
