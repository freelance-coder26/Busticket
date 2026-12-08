# Guide d'utilisation — receveur

L'application receveur est prévue pour Android. La connexion se fait sur l'écran de connexion partagé (`/`), qui redirige automatiquement vers l'espace receveur (`/receveur`) une fois identifié. Elle conserve localement les services et ventes non synchronisées. Se connecter périodiquement en ligne est nécessaire pour renouveler la session et synchroniser.

## Avant le service

1. Vérifier que le téléphone dispose de l'application installée, que la date/heure Android est correcte et que l'accès réseau à l'API est disponible.
2. Se connecter avec le login et le mot de passe fournis par le transporteur. À la première connexion (ou après une réinitialisation), l'application demande de choisir un nouveau mot de passe (8 caractères minimum) avant de donner accès au reste de l'écran.
3. Si un trajet était déjà ouvert (reprise après fermeture de l'app ou plantage), il réapparaît automatiquement. Sinon, choisir la ligne puis le terminus vers lequel vous roulez : cela ouvre le trajet sur le bus qui vous est attribué par le transporteur (vous ne choisissez pas le bus vous-même).
4. Si aucune ligne n'est proposée, ou si l'ouverture est refusée en indiquant qu'aucun bus n'est attribué, contacter le transporteur pour qu'il attribue un bus à votre compte receveur (page Utilisateurs de l'espace transporteur).

## Vendre un ticket

1. Appuyer sur le bouton correspondant au prix payé par le passager (1 à 6 tronçons ; le montant de chaque bouton vient du tarif par tronçon enregistré, jamais saisi à la main).
2. Vérifier l'aperçu du ticket affiché à l'écran, puis appuyer sur « Valider le paiement et imprimer ». Rien n'est enregistré avant ce moment : « Annuler » revient en arrière sans conséquence.
3. Donner le ticket imprimé au passager. Si l'imprimante est indisponible, la vente reste enregistrée et peut être réimprimée depuis l'historique.
4. Une réimpression porte la mention `DUPLICATA` et un compteur de réimpressions ; elle ne constitue pas une nouvelle vente.

Le numéro de ticket est créé hors ligne à partir du code du bus, du préfixe de l'appareil et de la date du jour (format `BUS-PREFIXE-AAAAMMJJ-0001`) : ce préfixe, propre à chaque appareil, évite qu'un remplacement d'appareil en cours de journée ne produise deux fois le même numéro pour le même bus. Ne pas supprimer les données de l'application ni réinitialiser son stockage avant que les ventes en attente aient été synchronisées.

## Clôturer un trajet

1. Appuyer sur « Clôturer le trajet » (nécessite d'être en ligne). L'écran de compte affiche le nombre de tickets par prix et le total attendu, recalculés à partir des tickets réellement enregistrés — jamais une saisie libre.
2. Compter les espèces en main et les saisir dans « Espèces comptées » (0 est autorisé, par exemple si aucun ticket n'a été vendu). L'écart (espèces comptées − total attendu) s'affiche en direct, en vert s'il est positif ou nul, en rouge s'il est négatif (manque).
3. Confirmer. Le trajet passe à l'état clôturé : il ne peut plus recevoir de vente et ne peut pas être réouvert. L'application revient automatiquement à l'écran d'ouverture d'un nouveau trajet — répéter autant de fois que nécessaire dans la journée.

## Clôturer la journée

Depuis l'écran d'ouverture d'un trajet (donc quand aucun trajet n'est en cours), un second encart propose de clôturer la journée : disponible uniquement en ligne, uniquement si aucun trajet n'est ouvert et qu'au moins un trajet clôturé n'a pas encore été reporté. La clôture fige un rapport journalier (date, bus, receveur, détail par trajet, totaux) à partir des tickets enregistrés; ce rapport reste consultable ensuite, y compris hors ligne, via « Voir le dernier rapport ». Un trajet commencé juste avant minuit et clôturé juste après est compté dans la journée de son heure de **début**.

## Connexion et synchronisation

- En ligne, les ventes en attente sont envoyées automatiquement. Vérifier dans l'historique que leur état est confirmé avant de quitter le service.
- Hors ligne, continuer à vendre; les données sont gardées dans le stockage local de l'application, puis synchronisées au retour du réseau.
- Un refus de synchronisation reste visible dans l'historique. Ne pas créer un second ticket pour contourner ce refus; transmettre le numéro de ticket au transporteur.
- Avant de terminer un service, examiner l'avertissement de ventes encore en attente. Laisser l'application ouverte lorsque la connexion revient.

## Imprimante Bluetooth

Utiliser une imprimante Bluetooth **BLE GATT** compatible ESC/POS, appairée/détectable et autorisée par Android. Dans la section imprimante, choisir le format papier, rechercher l'imprimante, la connecter puis lancer un ticket de test. Une imprimante Bluetooth Classic uniquement n'est pas prise en charge par l'adaptateur BLE actuel. Consulter [phase-4-bluetooth-printing.md](./phase-4-bluetooth-printing.md) pour la recette matérielle.

En cas d'échec, vérifier Bluetooth, les permissions Android de proximité, la charge de l'imprimante et le format papier. La vente enregistrée n'est pas annulée par un échec d'impression; réimprimer depuis l'historique après reconnexion.
