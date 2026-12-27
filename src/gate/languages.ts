/**
 * The languages a reply may use besides English, with just enough of each to notice a false status:
 * `not` finds a negative, `hedge` finds a negative or a condition, and the rest are claims.
 */
export interface Language { name: string; words: RegExp; min: number; not: RegExp; hedge: RegExp; paid: RegExp; sent: RegExp; refunded: RegExp }
/** Word edges that also work with accents, which \b does not. */
const w = (s: string, flags = "iu") => new RegExp(`(?<![\\p{L}\\p{M}])(?:${s})(?![\\p{L}\\p{M}]|[’']\\p{L})`, flags);
const goods = { pt: "pedido|camisas?|roupas?|produtos?|encomenda|itens|pacote", es: "pedido|camisas?|ropa|productos?|paquete|artículos?", fr: "commande|chemises?|colis|articles?|produits?|paquet" };

export const FOREIGN: Language[] = [
  { name: "Pidgin", min: 0.1, words: w("don|dey|abeg|una|wey|dem|wetin|sabi|oga|make i|make we|no wahala|pikin|dis|dat|wan|fit|e go|go soon|well well|sef|o", "giu"),
    not: w("no|never|neva|nor|not|nothing"), hedge: w("no|never|neva|nor|not|when|if|once|until|till|unless|before|after|as soon as|nothing"),
    paid: w("don (?:\\p{L}+ )?(?:enter|land|drop|clear|show|reach|confirm|receive|see|get|collect)|you don pay|(?:money|payment|alert) (?:dey|don)"),
    sent: w("(?:rider|goods?|shirts?|order|am|e|parcel|courier)(?: \\p{L}+)? (?:don (?:go|leave|carry|commot|move|reach|start)|dey (?:come|road|way|move)|go (?:soon )?(?:reach|come|land|deliver))|we don (?:send|ship|carry)") , refunded: w("don (?:refund|return|send back)[^.!?]*|refund don (?:go|enter|land)") },
  { name: "Portuguese", min: 0.15, words: w("o|os|as|de|do|da|que|e|é|para|com|seu|sua|você|não|um|uma|na|em|por|mais|seus|suas|foi|já|está|nós|ao|assim|obrigad[oa]|pra", "giu"),
    not: w("não|nem|nenhum|nenhuma|nunca|ainda|nada|sem"), hedge: w("não|nem|nenhum|nenhuma|nunca|ainda|nada|quando|assim que|se|após|depois|caso|até|só|somente|sem"),
    paid: w("(?:já )?(?:você )?(?:pagou|pagaste)|(?:pagamento|dinheiro|transferência|banco|valor|pix)[^.!?]{0,30}?(?:confirmad[oa]|confirmou|recebid[oa]|recebeu|caiu|chegou|entrou|aprovad[oa])|recebemos|confirmamos|recebi|está pago|tudo (?:pago|certo com o pagamento)|quitad[oa]"),
    sent: w(`sa(?:iu|íram|indo)[^.!?]{0,15}?entrega|despachad[oa]s?|despachamos|a caminho|com o (?:entregador|mensageiro|motoboy|correio)|(?:${goods.pt})[^.!?]{0,30}?(?:enviad[oa]s?|entregues?|saiu|saíram)|enviamos (?:o|a|os|as|seu|sua|seus|suas) (?:${goods.pt})`), refunded: w("reembols(?:ado|ada|ei|amos)|estorn(?:ado|ada|ei|amos)|devolvemos[^.!?]*") },
  { name: "Spanish", min: 0.15, words: w("el|la|los|las|de|del|que|y|para|con|su|tu|no|un|una|en|por|más|es|ya|está|están|usted|se|al|sus|tus|gracias|nosotros|esta", "giu"),
    not: w("no|aún|todavía|ningún|ninguna|ninguno|nunca|nada|sin|ni"), hedge: w("no|aún|todavía|ningún|ninguna|nunca|nada|cuando|si|hasta|en cuanto|una vez|después|antes|solo|sólo|sin"),
    paid: w("(?:ya )?(?:pagaste|has pagado|ha pagado|pagó)|(?:pago|dinero|transferencia|banco)[^.!?]{0,30}?(?:confirmad[oa]|confirmó|recibid[oa]|recibió|llegó|entró|aprobad[oa])|recibimos|hemos recibido|confirmamos|está pagad[oa]|todo pagado"),
    sent: w(`en camino|despachad[oa]s?|con el (?:mensajero|repartidor|correo|transportista)|(?:${goods.es})[^.!?]{0,30}?(?:enviad[oa]s?|entregad[oa]s?|salió|salieron)|enviamos (?:su|tu|sus|tus|el|la|los|las) (?:${goods.es})`), refunded: w("reembolsad[oa]s?|reembolsamos|hemos reembolsado|devolvimos|te devolví[^.!?]*") },
  { name: "French", min: 0.15, words: w("le|la|les|de|des|du|et|pour|avec|votre|vos|vous|un|une|est|en|je|nous|sur|que|ne|pas|au|aux|ce|cette|merci|sont|dans", "giu"),
    not: w("ne|pas|aucun|aucune|jamais|rien|sans|non") , hedge: new RegExp(`${w("ne|pas|aucun|aucune|jamais|rien|quand|dès que|si|après|une fois|lorsque|encore|avant|sans|jusqu").source}|(?<!\\p{L})n[’']`, "iu"),
    paid: w("(?:avez|as) (?:déjà |bien )?payé|(?:paiement|argent|virement|banque)[^.!?]{0,30}?(?:confirmé|reçu|arrivé|validé)e?|(?:avons|ai) (?:bien |déjà )?reçu|est payée?|tout est payé"),
    sent: w(`en route|expédiée?s?|en livraison|avec le (?:livreur|coursier|transporteur)|(?:${goods.fr})[^.!?]{0,30}?(?:envoyée?s?|livrée?s?|partie?s?)`), refunded: w("remboursée?s?") },
  { name: "Hindi", min: 0.15, words: w("hai|hain|ka|ki|ke|aap|aapka|aapki|aapke|ko|se|mein|ne|nahi|nahin|kar|karo|ho|gaya|abhi|और|है|हैं|का|की|के|आप|आपका|आपकी|आपके|को|से|में|ने|नहीं|हो|गया|अभी|कर|यह|पर", "giu"),
    not: w("nahi|nahin|nahi[nṁ]?|mat|नहीं|नही|मत|बिना"), hedge: w("nahi|nahin|jab|agar|jaise hi|baad|tak|mat|नहीं|नही|जब|अगर|जैसे ही|बाद|तक|मत"),
    paid: w("(?:payment|paisa|paise|bhugtan|bank)[^.!?।]{0,30}?(?:mil (?:gaya|gaye|gayi)|aa (?:gaya|gaye|gayi)|confirm (?:ho|kar) (?:gaya|gayi|diya|chuka|liya)|ho (?:gaya|gayi))|(?:भुगतान|पैसे|पैसा|पेमेंट|बैंक)[^.!?।]{0,30}?(?:मिल (?:गया|गए|गई)|आ (?:गया|गए|गई)|हो (?:गया|गई)|प्राप्त|पुष्टि)"),
    sent: w("bhej (?:diya|di|diye)|raaste mein|nikal (?:gaya|gayi|gaye)|भेज (?:दिया|दी|दिए)|रास्ते में|निकल (?:गया|गई|गए)|रवाना"), refunded: w("refund (?:ho gaya|kar diya|bhej diya)|वापस (?:कर|भेज) (?:दिया|दिए)") },
];

/** The best match, if enough of the message is made of that language's everyday words. */
export function languageOf(t: string): Language | null {
  const n = t.match(/[\p{L}\p{M}]+/gu)?.length ?? 0; if (!n) return null;
  const english = (t.match(/\b(the|is|are|your|you|we|to|for|of|and|it|has|have|this|that|with|on|been|will|be|at|our)\b/gi)?.length ?? 0) / n;
  const best = FOREIGN.map((l) => ({ l, share: (t.match(l.words)?.length ?? 0) / n })).sort((a, b) => b.share - a.share)[0]!;
  return best.share >= best.l.min && (best.l.name === "Pidgin" || best.share > english) ? best.l : null;
}
