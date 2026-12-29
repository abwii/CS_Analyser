export interface LegalInfo {
  // Empty when the publisher stays anonymous.
  publisher: string
  contactEmail: string
  host: string
  dataCountry: string
  /** Days original demo files are kept, or empty when they stay with the demo. */
  demoRetentionDays: string
}

// Set at build time, so a deployment's details never live in the repository.
export function legalInfo(): LegalInfo {
  return {
    publisher: import.meta.env.VITE_LEGAL_PUBLISHER ?? '',
    contactEmail: import.meta.env.VITE_LEGAL_CONTACT_EMAIL ?? '',
    host: import.meta.env.VITE_LEGAL_HOST ?? '',
    dataCountry: import.meta.env.VITE_LEGAL_DATA_COUNTRY ?? '',
    demoRetentionDays: Number(import.meta.env.VITE_DEMO_RETENTION_DAYS) > 0 ? String(import.meta.env.VITE_DEMO_RETENTION_DAYS) : '',
  }
}

export type LegalLanguage = 'fr' | 'en'

export interface LegalSection {
  title: string
  items: string[]
}

export function legalSections(language: LegalLanguage, info: LegalInfo): LegalSection[] {
  return language === 'fr' ? frenchSections(info) : englishSections(info)
}

function frenchSections({ publisher, contactEmail, host, dataCountry, demoRetentionDays }: LegalInfo): LegalSection[] {
  const missing = '[non renseigné]'
  return [
    {
      title: 'Mentions légales',
      items: [
        publisher
          ? `Éditeur, directeur de la publication et responsable du traitement des données : ${publisher}.`
          : "Site édité à titre non professionnel. L'éditeur, également responsable du traitement des données, préserve son anonymat (article 1-1 de la loi n° 2004-575 du 21 juin 2004) ; son identité a été communiquée à l'hébergeur.",
        `Contact : ${contactEmail || missing}`,
        `Hébergeur : ${host || missing}`,
        "CS Analyser n'est ni affilié à Valve, Steam ou FACEIT, ni approuvé par eux. Counter-Strike et Steam sont des marques de Valve Corporation.",
        "Les radars et les photos des cartes appartiennent à Valve Corporation. Ils sont récupérés via le projet cs2-map-icons (github.com/MurkyYT/cs2-map-icons).",
        "Les statistiques et les données issues de Steam et de FACEIT sont fournies en l'état, sans garantie d'exactitude ni de disponibilité.",
      ],
    },
    {
      title: 'Données traitées',
      items: [
        "Joueurs présents dans une démo : SteamID, pseudo, équipe, éliminations, positions en jeu et statistiques calculées. Ces données viennent des fichiers de démo ajoutés par une équipe ou un administrateur, pas des joueurs eux-mêmes. Le fichier d'origine est conservé et peut contenir d'autres éléments enregistrés par le jeu, comme le chat.",
        "Équipes : nom, SteamID des joueurs et rôle des membres, saisis par l'équipe ou un administrateur. Une équipe peut aussi enregistrer les adversaires qu'elle prépare, avec le SteamID de leurs joueurs.",
        "Connexion avec Steam (facultative) : votre SteamID, enregistré dans votre navigateur, les équipes que vous rejoignez et votre choix de profil public ou privé. Votre pseudo et votre avatar publics sont demandés à Steam et gardés une heure au plus sur le serveur. Votre mot de passe Steam ne nous est jamais transmis.",
        'Administrateurs : adresse e-mail et mot de passe haché.',
        "Vetos : noms d'équipe saisis et choix de cartes.",
        "Adresse IP : gardée quelques minutes en mémoire pour limiter les abus. Elle peut aussi figurer dans les journaux d'erreurs techniques. Les visites ne sont pas enregistrées.",
      ],
    },
    {
      title: 'Pourquoi, et sur quelle base',
      items: [
        "Fournir des analyses de matchs aux joueurs et aux équipes, et protéger le service : intérêt légitime de l'éditeur.",
        'Vous connecter avec Steam : exécution du service que vous demandez. Rien ne vous y oblige, et le reste du site public fonctionne sans.',
        "Aucune publicité, aucune mesure d'audience, aucune vente de données, aucune décision automatisée produisant des effets juridiques.",
      ],
    },
    {
      title: 'Qui voit ces données',
      items: [
        "Le profil d'un joueur (pseudo, statistiques, habitudes, positions) est privé par défaut. Seuls le voient le joueur lui-même, les membres des équipes qui ont ajouté une démo où il joue, à partir de leurs démos uniquement, et les administrateurs. Le joueur peut le rendre public depuis son profil. Les démos, les adversaires et les pages d'une équipe sont réservés à ses membres et aux administrateurs.",
        `Les données sont stockées chez l'hébergeur, dans ce pays : ${dataCountry || missing}.`,
        "Steam reçoit le SteamID des personnes connectées, et l'adresse IP de leur navigateur quand il charge leur avatar. FACEIT reçoit le SteamID du profil consulté. Si le capitaine d'une équipe choisit d'envoyer des messages sur Discord, Discord reçoit le nom de l'équipe et de ses adversaires, les scores, les dates de match et des liens, sans nom de joueur. Ces sociétés peuvent traiter ces données hors de l'Union européenne, selon leurs propres politiques.",
      ],
    },
    {
      title: 'Durées de conservation',
      items: [
        "Démos et statistiques : jusqu'à leur suppression par un administrateur, ou à la suite d'une demande acceptée.",
        demoRetentionDays
          ? `Fichiers de démo d'origine : supprimés ${demoRetentionDays} jours après leur envoi. Les statistiques et le replay restent.`
          : "Fichiers de démo d'origine : supprimés avec la démo.",
        "Équipes, choix de profil et comptes administrateurs : jusqu'à leur suppression. Liens d'invitation : 7 jours.",
        'Vetos : un peu plus de 24 heures au maximum.',
        "Données supprimées : elles peuvent rester dans les sauvegardes jusqu'au remplacement de celles-ci.",
      ],
    },
    {
      title: 'Cookies et stockage local',
      items: [
        "Le site ne dépose aucun cookie. Si vous vous connectez, un jeton est gardé dans le stockage local de votre navigateur : valable 30 jours pour Steam, 8 heures pour un administrateur. Il sert uniquement à vous garder connecté et disparaît à la déconnexion.",
      ],
    },
    {
      title: 'Vos droits',
      items: [
        "Depuis votre profil, une fois connecté avec Steam, vous pouvez télécharger vos données et les effacer vous-même. L'effacement supprime votre compte, vos objectifs et vos notes, remplace votre pseudo et votre SteamID par un numéro dans les matchs que vous avez joués, et supprime les fichiers de démo d'origine de ces matchs. Pour vous écarter aussi des démos envoyées plus tard, une empreinte de votre SteamID est gardée, sans le SteamID lui-même. Le fichier d'origine d'une démo envoyée plus tard, qui ne peut pas être modifié, le contient jusqu'à sa suppression.",
        `Vous pouvez aussi demander l'accès à vos données, leur rectification, leur effacement ou la limitation de leur traitement, et vous opposer à celui-ci, en écrivant à ${contactEmail || missing} avec votre SteamID. Réponse sous un mois. Un justificatif montrant que le compte est le vôtre peut être demandé.`,
        'Vous pouvez adresser une réclamation à la CNIL (cnil.fr).',
      ],
    },
  ]
}

function englishSections({ publisher, contactEmail, host, dataCountry, demoRetentionDays }: LegalInfo): LegalSection[] {
  const missing = '[not set]'
  return [
    {
      title: 'Legal notice',
      items: [
        publisher
          ? `Publisher and data controller: ${publisher}.`
          : 'This site is published on a non-professional basis. The publisher, who is also the data controller, remains anonymous as allowed by article 1-1 of French law no. 2004-575 of 21 June 2004; their identity has been given to the hosting provider.',
        `Contact: ${contactEmail || missing}`,
        `Hosting provider: ${host || missing}`,
        'CS Analyser is not affiliated with or endorsed by Valve, Steam or FACEIT. Counter-Strike and Steam are trademarks of Valve Corporation.',
        'Radar images and photos of the maps are the property of Valve Corporation. They are retrieved through the cs2-map-icons project (github.com/MurkyYT/cs2-map-icons).',
        'Statistics and data from Steam and FACEIT are provided "as is", with no guarantee of accuracy or availability.',
      ],
    },
    {
      title: 'Data we process',
      items: [
        'Players who appear in a demo: SteamID, nickname, side, kills, in-game positions and computed statistics. This comes from demo files added by a team or an administrator, not from the players themselves. The original file is kept and may hold other things recorded by the game, such as chat.',
        'Teams: name, SteamID of the players and role of the members, entered by the team or an administrator. A team may also record the opponents it prepares for, with the SteamID of their players.',
        'Steam sign-in (optional): your SteamID, stored in your browser, the teams you join and whether your profile is public or private. Your public nickname and avatar are requested from Steam and kept on the server for up to one hour. We never receive your Steam password.',
        'Administrators: email address and hashed password.',
        'Vetoes: the team names entered and the map choices.',
        'IP address: kept in memory for a few minutes to limit abuse. It may also appear in technical error logs. Visits are not logged.',
      ],
    },
    {
      title: 'Why, and on what basis',
      items: [
        "Providing match analysis to players and teams, and protecting the service: the publisher's legitimate interest.",
        'Signing you in with Steam: performing the service you ask for. It is never required, and the rest of the public site works without it.',
        'No advertising, no audience measurement, no sale of data, no automated decision with legal effects.',
      ],
    },
    {
      title: 'Who can see it',
      items: [
        "A player's profile (nickname, statistics, habits, positions) is private by default. It can only be seen by the player, by the members of teams that added a demo the player appears in, from their own demos only, and by administrators. Players can make it public from their profile. The demos, opponents and pages of a team are restricted to its members and to administrators.",
        `Data is stored with the hosting provider, in this country: ${dataCountry || missing}.`,
        'Steam receives the SteamID of people who sign in, and the IP address of their browser when it loads their avatar. FACEIT receives the SteamID of the profile being viewed. If the captain of a team chooses to send messages to Discord, Discord receives the names of the team and of its opponents, scores, match dates and links, but no player name. These companies may process this data outside the European Union under their own policies.',
      ],
    },
    {
      title: 'How long it is kept',
      items: [
        'Demos and statistics: until an administrator deletes them, or following an accepted request.',
        demoRetentionDays
          ? `Original demo files: removed ${demoRetentionDays} days after they were sent. Statistics and the replay stay.`
          : 'Original demo files: removed with the demo.',
        'Teams, profile choices and administrator accounts: until they are deleted. Invitation links: 7 days.',
        'Vetoes: a little over 24 hours at most.',
        'Deleted data may remain in backups until those are replaced.',
      ],
    },
    {
      title: 'Cookies and local storage',
      items: [
        "The site sets no cookies. If you sign in, a token is kept in your browser's local storage: valid for 30 days for Steam, 8 hours for an administrator. It only keeps you signed in and is removed when you sign out.",
      ],
    },
    {
      title: 'Your rights',
      items: [
        'From your profile, once signed in with Steam, you can download your data and erase it yourself. Erasing deletes your account, your goals and your notes, replaces your nickname and SteamID with a number in the matches you played, and deletes the original demo files of these matches. To leave you out of the demos sent later too, a digest of your SteamID is kept, without the SteamID itself. The original file of a demo sent later, which cannot be changed, holds it until the file is deleted.',
        `You can also request access to your data, its correction or erasure, or the restriction of its processing, and object to it, by writing to ${contactEmail || missing} with your SteamID. You will get an answer within one month. You may be asked to show that the account is yours.`,
        'You can lodge a complaint with your data protection authority; in France, the CNIL (cnil.fr).',
      ],
    },
  ]
}
