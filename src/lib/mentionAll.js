// "@all" in a chat message: everyone in that channel, group or thread's channel. Shared by the message box, the
// message itself and the server. "@All" (phones start with a capital) counts too; "@allan" and "a@all.com" don't.
export const ALL = "all";
export const tagsEveryone = (text) => /(^|\s)@all(?![\w.@-]*\w)/i.test(String(text || ""));
