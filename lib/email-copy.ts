/*
 * Copy for the emails sent to the couple, in every app language.
 * Kept out of messages/*.json, which are shipped to the browser; only
 * server code imports this file.
 * ICU syntax, formatted with next-intl's createTranslator.
 */
import type { WeddingReminderKind } from "@/types/database";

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
    reminders: {
        subject: Record<WeddingReminderKind, string>;
        heading: Record<WeddingReminderKind, string>;
        rsvpOpen: string; askThem: string; replies: string; noReply: string; people: string; unseated: string;
        notes: string; album: string; moreTime: string; openGuests: string; openPhotos: string;
    };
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
        reminders: {
            subject: {
                rsvp_reminder: "{pending, plural, one {# guest has} other {# guests have}} not replied yet",
                rsvp_closed: "Your guest count: {people}",
                wedding_week: "{days, plural, one {Your wedding is tomorrow} other {Your wedding is in # days}}",
                album_two_weeks: "Save your wedding photos before {date}",
                album_last_days: "{days, plural, one {Last day} other {# days left}} to save your wedding photos",
            },
            heading: {
                rsvp_reminder: "Replies for {wedding} close on {date}",
                rsvp_closed: "{people, plural, one {# person is} other {# people are}} coming to {wedding}",
                wedding_week: "{wedding}: the final numbers",
                album_two_weeks: "Your photos will be deleted on {date}",
                album_last_days: "Your photos will be deleted on {date}",
            },
            rsvpOpen: "{pending, plural, one {# guest has} other {# guests have}} not said yet whether they are coming.",
            askThem: "A short message from you usually helps.",
            replies: "{confirmed, plural, one {# invitation was accepted} other {# invitations were accepted}} and {declined} declined. Replies are now closed.",
            noReply: "{pending, plural, one {# guest} other {# guests}} never replied. You may want to call them before you confirm the numbers.",
            people: "{people, plural, one {# person is} other {# people are}} coming.",
            unseated: "{unseated, plural, one {# guest who is coming has} other {# guests who are coming have}} no table yet.",
            notes: "{notes, plural, one {# guest left} other {# guests left}} you a note, for example about food.",
            album: "The storage time for {wedding} ends on {date}. {photos, plural, one {# photo} other {# photos}} will then be deleted for good. Please save a copy before that day.",
            moreTime: "Do you need more time? Write to {contact} before then.",
            openGuests: "Open guest list",
            openPhotos: "Open photos",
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
        reminders: {
            subject: {
                rsvp_reminder: "{pending, plural, one {# Gast hat} other {# Gäste haben}} noch nicht geantwortet",
                rsvp_closed: "Eure Gästezahl: {people}",
                wedding_week: "{days, plural, one {Morgen ist eure Hochzeit} other {In # Tagen ist eure Hochzeit}}",
                album_two_weeks: "Sichert eure Hochzeitsfotos vor dem {date}",
                album_last_days: "{days, plural, one {Letzter Tag} other {Noch # Tage}}, um eure Hochzeitsfotos zu sichern",
            },
            heading: {
                rsvp_reminder: "Rückmeldungen für {wedding} sind bis {date} möglich",
                rsvp_closed: "{people, plural, one {# Person kommt} other {# Personen kommen}} zu {wedding}",
                wedding_week: "{wedding}: die endgültigen Zahlen",
                album_two_weeks: "Eure Fotos werden am {date} gelöscht",
                album_last_days: "Eure Fotos werden am {date} gelöscht",
            },
            rsvpOpen: "{pending, plural, one {# Gast hat} other {# Gäste haben}} noch nicht gesagt, ob sie kommen.",
            askThem: "Eine kurze Nachricht von euch hilft meistens.",
            replies: "{confirmed, plural, one {# Einladung wurde angenommen} other {# Einladungen wurden angenommen}}, {declined} abgesagt. Rückmeldungen sind jetzt geschlossen.",
            noReply: "{pending, plural, one {# Gast hat} other {# Gäste haben}} nie geantwortet. Ruft sie am besten an, bevor ihr die Zahlen bestätigt.",
            people: "{people, plural, one {# Person kommt} other {# Personen kommen}}.",
            unseated: "{unseated, plural, one {# Gast mit Zusage hat} other {# Gäste mit Zusage haben}} noch keinen Tisch.",
            notes: "{notes, plural, one {# Gast hat} other {# Gäste haben}} euch eine Notiz hinterlassen, zum Beispiel zum Essen.",
            album: "Die Speicherzeit für {wedding} endet am {date}. Dann {photos, plural, one {wird # Foto} other {werden # Fotos}} endgültig gelöscht. Bitte sichert vorher eine Kopie.",
            moreTime: "Braucht ihr mehr Zeit? Schreibt vorher an {contact}.",
            openGuests: "Gästeliste öffnen",
            openPhotos: "Fotos öffnen",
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
        reminders: {
            subject: {
                rsvp_reminder: "{pending, plural, one {# invité n’a} other {# invités n’ont}} pas encore répondu",
                rsvp_closed: "Votre nombre d’invités : {people}",
                wedding_week: "{days, plural, one {Votre mariage est demain} other {Votre mariage est dans # jours}}",
                album_two_weeks: "Enregistrez vos photos de mariage avant le {date}",
                album_last_days: "{days, plural, one {Dernier jour} other {Plus que # jours}} pour enregistrer vos photos de mariage",
            },
            heading: {
                rsvp_reminder: "Réponses pour {wedding} possibles jusqu’au {date}",
                rsvp_closed: "{people, plural, one {# personne vient} other {# personnes viennent}} à {wedding}",
                wedding_week: "{wedding} : les chiffres définitifs",
                album_two_weeks: "Vos photos seront supprimées le {date}",
                album_last_days: "Vos photos seront supprimées le {date}",
            },
            rsvpOpen: "{pending, plural, one {# invité n’a} other {# invités n’ont}} pas encore dit s’ils viennent.",
            askThem: "Un petit message de votre part aide souvent.",
            replies: "{confirmed, plural, one {# invitation acceptée} other {# invitations acceptées}} et {declined, plural, one {# refusée} other {# refusées}}. Les réponses sont maintenant closes.",
            noReply: "{pending, plural, one {# invité n’a} other {# invités n’ont}} jamais répondu. Appelez-les avant de confirmer les chiffres.",
            people: "{people, plural, one {# personne vient} other {# personnes viennent}}.",
            unseated: "{unseated, plural, one {# invité confirmé n’a} other {# invités confirmés n’ont}} pas encore de table.",
            notes: "{notes, plural, one {# invité vous a} other {# invités vous ont}} laissé un mot, par exemple au sujet du repas.",
            album: "La durée de conservation pour {wedding} se termine le {date}. {photos, plural, one {# photo sera alors définitivement supprimée} other {# photos seront alors définitivement supprimées}}. Enregistrez une copie avant cette date.",
            moreTime: "Besoin de plus de temps ? Écrivez à {contact} avant cette date.",
            openGuests: "Ouvrir la liste des invités",
            openPhotos: "Ouvrir les photos",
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
        reminders: {
            subject: {
                rsvp_reminder: "{pending, plural, one {# ospite non ha} other {# ospiti non hanno}} ancora risposto",
                rsvp_closed: "Il vostro numero di ospiti: {people}",
                wedding_week: "{days, plural, one {Il vostro matrimonio è domani} other {Il vostro matrimonio è tra # giorni}}",
                album_two_weeks: "Salvate le foto del matrimonio prima del {date}",
                album_last_days: "{days, plural, one {Ultimo giorno} other {Ancora # giorni}} per salvare le foto del matrimonio",
            },
            heading: {
                rsvp_reminder: "Risposte per {wedding} fino al {date}",
                rsvp_closed: "{people, plural, one {# persona viene} other {# persone vengono}} a {wedding}",
                wedding_week: "{wedding}: i numeri definitivi",
                album_two_weeks: "Le vostre foto saranno eliminate il {date}",
                album_last_days: "Le vostre foto saranno eliminate il {date}",
            },
            rsvpOpen: "{pending, plural, one {# ospite non ha ancora detto se verrà} other {# ospiti non hanno ancora detto se verranno}}.",
            askThem: "Un breve messaggio da parte vostra di solito aiuta.",
            replies: "{confirmed, plural, one {# invito accettato} other {# inviti accettati}} e {declined, plural, one {# rifiutato} other {# rifiutati}}. Le risposte ora sono chiuse.",
            noReply: "{pending, plural, one {# ospite non ha} other {# ospiti non hanno}} mai risposto. Conviene chiamarli prima di confermare i numeri.",
            people: "{people, plural, one {Viene # persona} other {Vengono # persone}}.",
            unseated: "{unseated, plural, one {# ospite confermato non ha} other {# ospiti confermati non hanno}} ancora un tavolo.",
            notes: "{notes, plural, one {# ospite vi ha} other {# ospiti vi hanno}} lasciato una nota, per esempio sul cibo.",
            album: "Il periodo di conservazione per {wedding} termina il {date}. {photos, plural, one {# foto sarà eliminata} other {# foto saranno eliminate}} definitivamente. Salvatene una copia prima di quel giorno.",
            moreTime: "Vi serve più tempo? Scrivete a {contact} prima di quella data.",
            openGuests: "Apri la lista degli ospiti",
            openPhotos: "Apri le foto",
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
        reminders: {
            subject: {
                rsvp_reminder: "{pending, plural, one {# гостин сè уште не одговорил} other {# гости сè уште не одговориле}}",
                rsvp_closed: "Вашиот број на гости: {people}",
                wedding_week: "{days, plural, one {Вашата свадба е утре} other {Вашата свадба е за # дена}}",
                album_two_weeks: "Зачувајте ги свадбените фотографии пред {date}",
                album_last_days: "{days, plural, one {Последен ден} other {Уште # дена}} да ги зачувате свадбените фотографии",
            },
            heading: {
                rsvp_reminder: "Одговори за {wedding} се примаат до {date}",
                rsvp_closed: "{people, plural, one {# лице доаѓа} other {# лица доаѓаат}} на {wedding}",
                wedding_week: "{wedding}: конечни бројки",
                album_two_weeks: "Вашите фотографии ќе се избришат на {date}",
                album_last_days: "Вашите фотографии ќе се избришат на {date}",
            },
            rsvpOpen: "{pending, plural, one {# гостин сè уште не кажал дали доаѓа} other {# гости сè уште не кажале дали доаѓаат}}.",
            askThem: "Обично помага кратка порака од вас.",
            replies: "Прифатени покани: {confirmed}, одбиени: {declined}. Одговорите сега се затворени.",
            noReply: "{pending, plural, one {# гостин воопшто не одговорил} other {# гости воопшто не одговориле}}. Јавете им се пред да ги потврдите бројките.",
            people: "{people, plural, one {Доаѓа # лице} other {Доаѓаат # лица}}.",
            unseated: "{unseated, plural, one {# потврден гостин сè уште нема маса} other {# потврдени гости сè уште немаат маса}}.",
            notes: "{notes, plural, one {# гостин ви остави порака} other {# гости ви оставија порака}}, на пример за храната.",
            album: "Рокот за чување за {wedding} истекува на {date}. Потоа {photos, plural, one {# фотографија ќе биде трајно избришана} other {# фотографии ќе бидат трајно избришани}}. Зачувајте копија пред тој ден.",
            moreTime: "Ви треба повеќе време? Пишете на {contact} пред тој датум.",
            openGuests: "Отвори листа на гости",
            openPhotos: "Отвори фотографии",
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
        reminders: {
            subject: {
                rsvp_reminder: "{pending, plural, one {# i ftuar nuk është përgjigjur} other {# të ftuar nuk janë përgjigjur}} ende",
                rsvp_closed: "Numri i të ftuarve tuaj: {people}",
                wedding_week: "{days, plural, one {Dasma juaj është nesër} other {Dasma juaj është pas # ditësh}}",
                album_two_weeks: "Ruani fotot e dasmës para datës {date}",
                album_last_days: "{days, plural, one {Dita e fundit} other {Edhe # ditë}} për të ruajtur fotot e dasmës",
            },
            heading: {
                rsvp_reminder: "Përgjigjet për {wedding} pranohen deri më {date}",
                rsvp_closed: "{people, plural, one {# person vjen} other {# persona vijnë}} në {wedding}",
                wedding_week: "{wedding}: numrat përfundimtarë",
                album_two_weeks: "Fotot tuaja do të fshihen më {date}",
                album_last_days: "Fotot tuaja do të fshihen më {date}",
            },
            rsvpOpen: "{pending, plural, one {# i ftuar nuk ka thënë ende nëse vjen} other {# të ftuar nuk kanë thënë ende nëse vijnë}}.",
            askThem: "Një mesazh i shkurtër nga ju zakonisht ndihmon.",
            replies: "Ftesa të pranuara: {confirmed}, të refuzuara: {declined}. Përgjigjet tani janë mbyllur.",
            noReply: "{pending, plural, one {# i ftuar nuk u përgjigj} other {# të ftuar nuk u përgjigjën}} fare. Telefononi para se të konfirmoni numrat.",
            people: "{people, plural, one {Vjen # person} other {Vijnë # persona}}.",
            unseated: "{unseated, plural, one {# i ftuar i konfirmuar nuk ka} other {# të ftuar të konfirmuar nuk kanë}} ende tavolinë.",
            notes: "{notes, plural, one {# i ftuar ju la} other {# të ftuar ju lanë}} një shënim, për shembull për ushqimin.",
            album: "Koha e ruajtjes për {wedding} përfundon më {date}. Atëherë {photos, plural, one {# foto do të fshihet} other {# foto do të fshihen}} përgjithmonë. Ruani një kopje para asaj dite.",
            moreTime: "Ju duhet më shumë kohë? Shkruani te {contact} para asaj date.",
            openGuests: "Hap listën e të ftuarve",
            openPhotos: "Hap fotot",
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
        reminders: {
            subject: {
                rsvp_reminder: "{pending} misafir henüz yanıt vermedi",
                rsvp_closed: "Misafir sayınız: {people}",
                wedding_week: "{days, plural, one {Düğününüz yarın} other {Düğününüze # gün kaldı}}",
                album_two_weeks: "Düğün fotoğraflarınızı {date} tarihinden önce kaydedin",
                album_last_days: "Düğün fotoğraflarınızı kaydetmek için {days, plural, one {son gün} other {# gün kaldı}}",
            },
            heading: {
                rsvp_reminder: "{wedding} için yanıtlar {date} tarihinde kapanıyor",
                rsvp_closed: "{wedding} için {people} kişi geliyor",
                wedding_week: "{wedding}: kesin sayılar",
                album_two_weeks: "Fotoğraflarınız {date} tarihinde silinecek",
                album_last_days: "Fotoğraflarınız {date} tarihinde silinecek",
            },
            rsvpOpen: "{pending} misafir gelip gelmeyeceğini henüz bildirmedi.",
            askThem: "Sizden kısa bir mesaj genellikle işe yarar.",
            replies: "Kabul edilen davet: {confirmed}, reddedilen: {declined}. Yanıtlar artık kapalı.",
            noReply: "{pending} misafir hiç yanıt vermedi. Sayıları onaylamadan önce onları arayabilirsiniz.",
            people: "{people} kişi geliyor.",
            unseated: "Onay veren {unseated} misafirin henüz masası yok.",
            notes: "{notes} misafir size not bıraktı, örneğin yemek hakkında.",
            album: "{wedding} için saklama süresi {date} tarihinde bitiyor. O gün {photos} fotoğraf kalıcı olarak silinecek. Lütfen o günden önce bir kopyasını kaydedin.",
            moreTime: "Daha fazla zamana mı ihtiyacınız var? O tarihten önce {contact} adresine yazın.",
            openGuests: "Misafir listesini aç",
            openPhotos: "Fotoğrafları aç",
        },
    },
};
