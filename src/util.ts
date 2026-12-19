const nonceLength = 32;
const nonceCharacters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export function getNonce() {
    let text = "";
    for (let i = 0; i < nonceLength; i++)
        text += nonceCharacters.charAt(Math.floor(Math.random() * nonceCharacters.length));
    return text;
}
