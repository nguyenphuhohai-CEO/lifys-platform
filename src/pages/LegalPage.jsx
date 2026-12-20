import React, { useEffect } from 'react';
import SiteFooter from '../components/SiteFooter';
import { useI18n } from '../i18n';

const VERSION = '18 octobre 2026';
const CONTACT = '[À COMPLÉTER : e-mail de contact]';
const VARS = { contact: CONTACT, company: '[À COMPLÉTER : raison sociale et adresse]', mediator: '[À COMPLÉTER : médiateur]' };

const PAGES = {
  cgu: {
    title: 'Conditions générales d’utilisation',
    sections: [
      ['1. Objet', 'Les présentes conditions régissent l’utilisation de Lifys, service de mise en relation permettant de faire des rencontres dans cinq catégories : amicales, amoureuses, sans lendemain, mariage et professionnelles.'],
      ['2. Accès au service', 'Le service est réservé aux personnes majeures (18 ans révolus). En créant un compte, vous confirmez avoir au moins 18 ans, que les informations fournies sont exactes et que vous n’utiliserez qu’un seul compte.'],
      ['3. Compte et sécurité', 'Vous êtes responsable de la confidentialité de votre mot de passe. Une adresse e-mail valide doit être confirmée pour accéder aux fonctionnalités de rencontre. Prévenez-nous immédiatement en cas d’utilisation frauduleuse de votre compte.'],
      ['4. Règles de conduite', 'Il est interdit de : usurper une identité, publier des contenus illicites, haineux, violents, pornographiques ou discriminatoires, harceler d’autres membres, démarcher à des fins commerciales ou frauduleuses (arnaques, escroqueries sentimentales), ou contourner les mesures de sécurité du service. Les rencontres « sans lendemain » doivent toujours reposer sur le consentement explicite de toutes les personnes concernées.'],
      ['5. Modération', 'Chaque membre peut signaler ou bloquer un profil. Lifys peut examiner les signalements, supprimer des contenus et suspendre ou supprimer tout compte contrevenant aux présentes conditions, sans préavis en cas de manquement grave.'],
      ['6. Contenus', 'Vous conservez vos droits sur les contenus que vous publiez et accordez à Lifys une licence limitée, non exclusive, pour les afficher aux autres membres dans le cadre du service.'],
      ['7. Rencontres en personne', 'Lifys ne vérifie pas l’identité des membres. Soyez prudent : retrouvez-vous dans un lieu public, informez un proche et ne communiquez jamais d’argent ni d’informations bancaires.'],
      ['8. Responsabilité', 'Lifys est un intermédiaire technique et n’est pas responsable du comportement des membres ni des rencontres. Le service est fourni « en l’état », sans garantie de disponibilité continue, dans les limites autorisées par la loi.'],
      ['9. Offres, abonnement et publicités', 'Lifys propose une offre Gratuite, financée par des publicités affichées dans le service, et une offre Premium, sans publicité, au prix affiché sur la page Offres (TTC, par mois). L’abonnement Premium est payé via Stripe, se renouvelle automatiquement chaque mois et est résiliable à tout moment depuis la page Offres (« Gérer mon abonnement ») ; la résiliation prend effet à la fin de la période en cours, sans remboursement prorata temporis. Conformément à l’article L221-28 du Code de la consommation, vous demandez l’exécution immédiate du service et reconnaissez perdre votre droit de rétractation dès l’activation du Premium, sauf obligation légale contraire. En cas de défaut de paiement, le compte repasse à l’offre Gratuite.'],
      ['10. Suppression du compte', 'Vous pouvez supprimer votre compte à tout moment depuis la page Profil. Vos données sont alors effacées, sous réserve des obligations légales de conservation.'],
      ['12. Publications et sorties', 'Les publications, offres, sorties et photos que vous partagez doivent respecter les règles de conduite. Vous pouvez signaler tout contenu ; un contenu signalé par plusieurs membres peut être masqué automatiquement puis supprimé après examen, et son auteur suspendu en cas de manquement grave. Vous restez responsable des sorties que vous organisez.'],
      ['11. Modification, droit applicable', 'Lifys peut modifier ces conditions ; les membres en seront informés. Les présentes sont soumises au droit français. En cas de litige, vous pouvez recourir à un médiateur de la consommation : {mediator}.'],
    ],
  },
  confidentialite: {
    title: 'Politique de confidentialité',
    sections: [
      ['1. Responsable du traitement', '{company}. Contact : {contact}.'],
      ['2. Données collectées', 'Adresse e-mail, mot de passe (stocké uniquement sous forme hachée), prénom, âge, ville, biographie, centres d’intérêt, photo (fichier ou URL), catégories de rencontre, likes, matchs, messages, signalements et blocages, date d’acceptation des CGU, offre souscrite (Gratuit ou Premium) et identifiants client Stripe. Les données de carte bancaire sont traitées uniquement par Stripe et ne sont jamais stockées par Lifys.'],
      ['3. Finalités et bases légales', 'Fournir le service de rencontre et gérer l’abonnement Premium (exécution du contrat) ; conserver les justificatifs de paiement (obligation comptable) ; assurer la sécurité, lutter contre la fraude et modérer (intérêt légitime) ; respecter nos obligations légales. Les e-mails que nous envoyons sont strictement transactionnels (confirmation d’adresse).'],
      ['4. Données sensibles', 'Votre catégorie de rencontre et vos messages peuvent révéler des informations relevant de votre vie intime. Ne publiez que ce que vous souhaitez partager ; ces données ne sont jamais utilisées à des fins publicitaires.'],
      ['5. Destinataires', 'Les autres membres voient votre profil public (prénom, âge, ville, bio, centres d’intérêt, photo, catégorie), jamais votre e-mail. Nos prestataires techniques (hébergement, envoi d’e-mails, paiement par Stripe) traitent les données uniquement pour notre compte. Aucune donnée n’est vendue.'],
      ['6. Durée de conservation', 'Les données sont conservées tant que le compte est actif et supprimées à sa suppression. Les comptes inactifs pendant plus de 3 ans peuvent être supprimés.'],
      ['7. Vos droits', 'Accès, rectification, effacement, portabilité, limitation et opposition. Depuis la page Profil, vous pouvez télécharger vos données et supprimer votre compte. Pour toute autre demande : {contact}. Vous pouvez saisir la CNIL (www.cnil.fr).'],
      ['8. Cookies et stockage local', 'Les publicités de l’offre Gratuite sont actuellement des encarts internes à Lifys, sans cookie publicitaire ni traceur ; tout réseau publicitaire tiers et tout outil de mesure d’audience (Google Analytics, IP anonymisée) ne sont activés qu’avec votre consentement préalable, que vous pouvez retirer à tout moment via « Gérer les cookies ». Un jeton de session et votre choix de langue sont conservés dans le stockage local de votre navigateur pour vous maintenir connecté.'],
      ['9. Sécurité', 'Connexion chiffrée (HTTPS), mots de passe hachés, limitation des tentatives de connexion et accès restreint aux données.'],
      ['10. Informations facultatives par site', 'Selon le site, vous pouvez renseigner des champs facultatifs (situation, enfants, tabac, religion, valeurs, métier, compétences, lien LinkedIn…). Certains peuvent révéler des données sensibles (religion, vie intime) : ils ne sont traités qu’avec votre consentement explicite, donné en les renseignant, visibles par les autres membres du même site, et modifiables ou supprimables à tout moment depuis la page Profil. Un score de compatibilité est calculé automatiquement à partir de ces champs ; il n’a aucun effet juridique.'],
      ['11. Compte unique', 'Un même compte (e-mail et mot de passe) donne accès aux 5 sites Lifys ; chaque site conserve son propre profil et ses propres interactions. La suppression du compte efface les données de tous les sites.'],
      ['12. Publications, sorties, photos et signalements', 'Les publications (Lifys Pro), sorties (Lifys Amis) et photos de galerie sont visibles par les autres membres du même site tant que vous ne les supprimez pas ; elles sont effacées avec votre compte. Lorsqu’un contenu est signalé, le signalement (motif, extrait du contenu, auteur et signaleur) est conservé pour la modération ; un contenu signalé par plusieurs membres est masqué automatiquement dans l’attente d’un examen. Le mode « Ce soir » n’expose votre disponibilité que 12 heures.'],
      ['13. Messages vocaux, partage de rendez-vous, arbre familial et salon', 'Les messages vocaux sont stockés de façon privée et accessibles uniquement aux deux participants de la conversation. Le partage de rendez-vous génère un lien secret montrant le lieu et l’heure à un proche que vous choisissez ; vous pouvez le supprimer à tout moment. L’arbre familial contient des informations sur des tiers (prénoms, liens) : ne saisissez que ce que ces personnes accepteraient de partager. La dictée vocale du salon utilise le service de reconnaissance de votre navigateur (par exemple Google pour Chrome), qui peut transmettre l’audio à son éditeur. Genre, pronoms, orientation et série de jours sont facultatifs ; vous pouvez masquer votre âge et votre distance ou mettre votre profil en pause. Toutes ces données sont incluses dans l’export et effacées avec votre compte.'],
    ],
  },
  'mentions-legales': {
    title: 'Mentions légales',
    sections: [
      ['1. Éditeur', '[À COMPLÉTER : raison sociale, forme juridique, capital, adresse, SIREN/RCS, numéro de TVA]'],
      ['2. Directeur de la publication', '[À COMPLÉTER]'],
      ['3. Contact', CONTACT],
      ['4. Hébergeur', '[À COMPLÉTER : nom, adresse et téléphone de l’hébergeur]'],
      ['5. Services couverts', 'Les présentes mentions s’appliquent à Lifys et à l’ensemble de ses sites et modules : Lifys Amis (rencontres amicales), Lifys Love (rencontres amoureuses), Lifys Éphémère (rencontres sans lendemain), Lifys Mariage (rencontres en vue du mariage) et Lifys Pro (rencontres professionnelles), ainsi que leurs modules communs : profils et découverte, matchs et messagerie privée (texte, vocal, appel vidéo), salon de discussion, amis et amis d’amis, arbre familial, partage de rendez-vous, publications, sorties, photos, offres Gratuit et Premium, publicités et notifications.'],
      ['6. Accès réservé aux majeurs', 'Lifys est strictement réservé aux personnes âgées de 18 ans révolus. Lifys ne vérifie pas l’identité des membres : les profils ne sont pas certifiés et le badge « vérifié » ou « selfie vérifié » n’est qu’un indice, non une garantie.'],
      ['7. Propriété intellectuelle', 'La marque Lifys, le logo, l’interface, les textes et le code du service sont protégés. Toute reproduction non autorisée est interdite. Les membres conservent leurs droits sur les contenus qu’ils publient (photos, textes, messages vocaux) et concèdent à Lifys une licence limitée pour les afficher dans le service. Les marques des réseaux sociaux cités appartiennent à leurs propriétaires et sont affichées à titre de liens uniquement.'],
      ['8. Signalement de contenus illicites', 'Tout membre peut signaler un profil, un message, une publication ou un message du salon depuis le service, ou écrire à l’adresse de contact ci-dessus. Lifys examine les signalements, retire promptement les contenus manifestement illicites et peut suspendre les comptes concernés. Les contenus signalés par plusieurs membres sont masqués automatiquement dans l’attente d’un examen.'],
      ['9. Données personnelles et cookies', 'Le traitement des données personnelles (profils, messages, voix, arbre familial, partage de rendez-vous, notifications, mesure d’audience) est décrit dans la Politique de confidentialité, qui précise vos droits d’accès, de rectification, d’effacement et de portabilité, ainsi que la possibilité de saisir la CNIL (www.cnil.fr). Les cookies non essentiels ne sont activés qu’avec votre consentement.'],
      ['10. Paiement et abonnement', 'Les paiements de l’offre Premium sont traités par Stripe ; Lifys ne stocke aucune donnée de carte bancaire. Les conditions d’abonnement, de résiliation et de rétractation figurent dans les Conditions générales d’utilisation.'],
      ['11. Services et prestataires tiers', 'Lifys s’appuie sur des prestataires tiers : hébergement, envoi d’e-mails, Stripe (paiement), connexions via fournisseurs d’identité (OAuth), Google Analytics (mesure d’audience, avec consentement), notifications push du navigateur, Jitsi Meet (appels vidéo) et, pour la dictée vocale du salon, le service de reconnaissance de votre navigateur. Ces services sont régis par leurs propres conditions.'],
      ['12. Responsabilité', 'Lifys est un intermédiaire technique et n’est pas responsable du comportement des membres, des contenus qu’ils publient ni des rencontres en personne. Rencontrez-vous dans un lieu public, prévenez un proche (fonction de partage de rendez-vous) et ne communiquez jamais d’argent. Le service est fourni sans garantie de disponibilité continue.'],
      ['13. Médiation et droit applicable', 'Les présentes mentions sont soumises au droit français. Conformément au Code de la consommation, vous pouvez recourir gratuitement à un médiateur de la consommation : {mediator}. Plateforme européenne de règlement en ligne des litiges : ec.europa.eu/consumers/odr.'],
    ],
  },
};

export default function LegalPage({ page }) {
  const { t } = useI18n();
  const vars = VARS;
  const content = PAGES[page];

  useEffect(() => {
    document.title = `${content.title} · Lifys`;
  }, [content.title]);

  return (
    <div className="app-shell">
      <main className="page-shell legal-page">
        <a className="legal-back" href="/">← {t('Retour à Lifys')}</a>
        <h1>{t(content.title)}</h1>
        <p className="legal-meta">{t('Version du {date}', { date: t(VERSION) })}</p>
        <p className="legal-draft">
          {t('Document type en cours de finalisation : les mentions entre crochets doivent être complétées et l’ensemble validé par un professionnel du droit avant l’ouverture au public.')}
        </p>
        {content.sections.map(([heading, text]) => (
          <section key={heading}>
            <h2>{t(heading)}</h2>
            <p>{t(text, vars)}</p>
          </section>
        ))}
      </main>
      <SiteFooter />
    </div>
  );
}


