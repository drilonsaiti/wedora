/*
 * Copy for the emails sent to the couple, in every app language.
 * Kept out of messages/*.json, which are shipped to the browser; only
 * server code imports this file.
 * ICU syntax, formatted with next-intl's createTranslator.
 */
export const emailLocales = ["en", "de", "fr", "it", "mk", "sq", "tr"] as const;
export type EmailLocale = (typeof emailLocales)[number];

export function isEmailLocale(value: unknown): value is EmailLocale {
    return typeof value === "string" && (emailLocales as readonly string[]).includes(value);
}

type EmailCopy = {
    footer: string;
    rsvp: { subject: string; heading: string; body: string; partySize: string };
    rsvpDigest: { subject: string; heading: string; summary: string; status: string; more: string };
    photos: { subject: string; heading: string; body: string; latest: string; fallbackWedding: string };
};

export const emailCopy: Record<EmailLocale, EmailCopy> = {
    en: {
        footer: "Sent automatically by Wedora.",
        rsvp: {
            subject: "RSVP from {guest}: {status, select, confirmed {attending} declined {not attending} other {pending}}",
            heading: "New RSVP for {wedding}",
            body: "{guest} replied: {status, select, confirmed {attending} declined {not attending} other {no answer yet}}.",
            partySize: "Party size: {count}",
        },
        rsvpDigest: {
            subject: "{count, plural, one {# new RSVP} other {# new RSVPs}} for {wedding}",
            heading: "New RSVPs for {wedding}",
            summary: "Attending: {confirmed}, not attending: {declined}",
            status: "{status, select, confirmed {attending} declined {not attending} other {no answer yet}}",
            more: "and {count} more",
        },
        photos: {
            subject: "{count, plural, one {# new photo} other {# new photos}} for {wedding}",
            heading: "New photos for {wedding}",
            body: "{count, plural, one {A guest added # photo} other {Guests added # photos}} to your gallery.",
            latest: "Latest from {guest}.",
            fallbackWedding: "your wedding",
        },
    },
    de: {
        footer: "Automatisch gesendet von Wedora.",
        rsvp: {
            subject: "Rückmeldung von {guest}: {status, select, confirmed {kommt} declined {kommt nicht} other {offen}}",
            heading: "Neue Rückmeldung für {wedding}",
            body: "{guest} hat geantwortet: {status, select, confirmed {kommt} declined {kommt nicht} other {noch keine Antwort}}.",
            partySize: "Anzahl Personen: {count}",
        },
        rsvpDigest: {
            subject: "{count, plural, one {# neue Rückmeldung} other {# neue Rückmeldungen}} für {wedding}",
            heading: "Neue Rückmeldungen für {wedding}",
            summary: "Zusagen: {confirmed}, Absagen: {declined}",
            status: "{status, select, confirmed {kommt} declined {kommt nicht} other {noch keine Antwort}}",
            more: "und {count} weitere",
        },
        photos: {
            subject: "{count, plural, one {# neues Foto} other {# neue Fotos}} für {wedding}",
            heading: "Neue Fotos für {wedding}",
            body: "{count, plural, one {Ein Gast hat # Foto} other {Gäste haben # Fotos}} zu eurer Galerie hinzugefügt.",
            latest: "Zuletzt von {guest}.",
            fallbackWedding: "eure Hochzeit",
        },
    },
    fr: {
        footer: "Envoyé automatiquement par Wedora.",
        rsvp: {
            subject: "Réponse de {guest} : {status, select, confirmed {présent} declined {absent} other {en attente}}",
            heading: "Nouvelle réponse pour {wedding}",
            body: "{guest} a répondu : {status, select, confirmed {présent} declined {absent} other {pas encore de réponse}}.",
            partySize: "Nombre de personnes : {count}",
        },
        rsvpDigest: {
            subject: "{count, plural, one {# nouvelle réponse} other {# nouvelles réponses}} pour {wedding}",
            heading: "Nouvelles réponses pour {wedding}",
            summary: "Présents : {confirmed}, absents : {declined}",
            status: "{status, select, confirmed {présent} declined {absent} other {pas encore de réponse}}",
            more: "et {count, plural, one {# autre} other {# autres}}",
        },
        photos: {
            subject: "{count, plural, one {# nouvelle photo} other {# nouvelles photos}} pour {wedding}",
            heading: "Nouvelles photos pour {wedding}",
            body: "{count, plural, one {Un invité a ajouté # photo} other {Des invités ont ajouté # photos}} à votre galerie.",
            latest: "Dernière en date : {guest}.",
            fallbackWedding: "votre mariage",
        },
    },
    it: {
        footer: "Inviato automaticamente da Wedora.",
        rsvp: {
            subject: "Risposta di {guest}: {status, select, confirmed {presente} declined {assente} other {in attesa}}",
            heading: "Nuova risposta per {wedding}",
            body: "{guest} ha risposto: {status, select, confirmed {presente} declined {assente} other {nessuna risposta ancora}}.",
            partySize: "Numero di persone: {count}",
        },
        rsvpDigest: {
            subject: "{count, plural, one {# nuova risposta} other {# nuove risposte}} per {wedding}",
            heading: "Nuove risposte per {wedding}",
            summary: "Presenti: {confirmed}, assenti: {declined}",
            status: "{status, select, confirmed {presente} declined {assente} other {nessuna risposta ancora}}",
            more: "e altri {count}",
        },
        photos: {
            subject: "{count, plural, one {# nuova foto} other {# nuove foto}} per {wedding}",
            heading: "Nuove foto per {wedding}",
            body: "{count, plural, one {Un ospite ha aggiunto # foto} other {Gli ospiti hanno aggiunto # foto}} alla vostra galleria.",
            latest: "L’ultima da {guest}.",
            fallbackWedding: "il vostro matrimonio",
        },
    },
    mk: {
        footer: "Автоматски испратено од Wedora.",
        rsvp: {
            subject: "Одговор од {guest}: {status, select, confirmed {доаѓа} declined {не доаѓа} other {на чекање}}",
            heading: "Нов одговор за {wedding}",
            body: "{guest} одговори: {status, select, confirmed {доаѓа} declined {не доаѓа} other {сè уште нема одговор}}.",
            partySize: "Број на лица: {count}",
        },
        rsvpDigest: {
            subject: "{count, plural, one {# нов одговор} other {# нови одговори}} за {wedding}",
            heading: "Нови одговори за {wedding}",
            summary: "Доаѓаат: {confirmed}, не доаѓаат: {declined}",
            status: "{status, select, confirmed {доаѓа} declined {не доаѓа} other {сè уште нема одговор}}",
            more: "и уште {count}",
        },
        photos: {
            subject: "{count, plural, one {# нова фотографија} other {# нови фотографии}} за {wedding}",
            heading: "Нови фотографии за {wedding}",
            body: "{count, plural, one {Гостин додаде # фотографија} other {Гостите додадоа # фотографии}} во вашата галерија.",
            latest: "Последна од {guest}.",
            fallbackWedding: "вашата свадба",
        },
    },
    sq: {
        footer: "Dërguar automatikisht nga Wedora.",
        rsvp: {
            subject: "Përgjigje nga {guest}: {status, select, confirmed {vjen} declined {nuk vjen} other {në pritje}}",
            heading: "Përgjigje e re për {wedding}",
            body: "{guest} u përgjigj: {status, select, confirmed {vjen} declined {nuk vjen} other {ende pa përgjigje}}.",
            partySize: "Numri i personave: {count}",
        },
        rsvpDigest: {
            subject: "{count, plural, one {# përgjigje e re} other {# përgjigje të reja}} për {wedding}",
            heading: "Përgjigje të reja për {wedding}",
            summary: "Vijnë: {confirmed}, nuk vijnë: {declined}",
            status: "{status, select, confirmed {vjen} declined {nuk vjen} other {ende pa përgjigje}}",
            more: "dhe {count} të tjerë",
        },
        photos: {
            subject: "{count, plural, one {# foto e re} other {# foto të reja}} për {wedding}",
            heading: "Foto të reja për {wedding}",
            body: "{count, plural, one {Një i ftuar shtoi # foto} other {Të ftuarit shtuan # foto}} në galerinë tuaj.",
            latest: "E fundit nga {guest}.",
            fallbackWedding: "dasma juaj",
        },
    },
    tr: {
        footer: "Wedora tarafından otomatik olarak gönderildi.",
        rsvp: {
            subject: "{guest} yanıt verdi: {status, select, confirmed {katılıyor} declined {katılmıyor} other {beklemede}}",
            heading: "{wedding} için yeni LCV yanıtı",
            body: "{guest} yanıt verdi: {status, select, confirmed {katılıyor} declined {katılmıyor} other {henüz yanıt yok}}.",
            partySize: "Kişi sayısı: {count}",
        },
        rsvpDigest: {
            subject: "{wedding} için {count, plural, one {# yeni LCV yanıtı} other {# yeni LCV yanıtı}}",
            heading: "{wedding} için yeni LCV yanıtları",
            summary: "Katılan: {confirmed}, katılmayan: {declined}",
            status: "{status, select, confirmed {katılıyor} declined {katılmıyor} other {henüz yanıt yok}}",
            more: "ve {count} kişi daha",
        },
        photos: {
            subject: "{wedding} için {count, plural, one {# yeni fotoğraf} other {# yeni fotoğraf}}",
            heading: "{wedding} için yeni fotoğraflar",
            body: "{count, plural, one {Bir misafir galerinize # fotoğraf ekledi} other {Misafirler galerinize # fotoğraf ekledi}}.",
            latest: "En son {guest} ekledi.",
            fallbackWedding: "düğününüz",
        },
    },
};
