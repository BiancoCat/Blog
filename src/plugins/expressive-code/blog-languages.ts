import { definePlugin } from "@expressive-code/core";

// TextMate scopes keep the two palettes in sync without rewriting any code.
export const routerOS = {
	name: "routeros",
	scopeName: "source.routeros",
	patterns: [
		{ name: "comment.line.number-sign", match: "#.*$" },
		{
			name: "string.quoted.double",
			begin: '"',
			end: '"',
			patterns: [
				{ name: "constant.character.escape", match: "\\\\." },
				{ name: "variable.other", match: "\\$[\\w-]+" },
			],
		},
		{
			name: "keyword.control",
			match: ":[a-zA-Z][\\w-]*|\\b(?:do|else|on-error)\\b",
		},
		{ name: "variable.other", match: "\\$[\\w-]+" },
		{ name: "entity.name.tag", match: "/[a-z][\\w/-]*" },
		{ name: "variable.parameter", match: "[\\w-]+(?==)" },
		{
			name: "entity.name.function",
			match:
				"\\b(?:add|set|get|find|remove|print|fetch|read|enable|disable|move|put)\\b",
		},
		{
			name: "constant.language",
			match: "\\b(?:true|false|yes|no|accept|drop|return)\\b",
		},
		{
			name: "constant.numeric",
			match: "\\b[0-9]+(?:\\.[0-9]+)*(?:ms|s|m|h|d)?\\b",
		},
		{ name: "keyword.operator", match: "[=<>!+*/-]+" },
	],
};

// Light accents for the diagrams and command output marked as text in notes.
export const networkOutput = {
	name: "output",
	scopeName: "text.network-output",
	patterns: [
		{ name: "comment.line", match: "^\\s*#.*$" },
		{
			name: "constant.numeric",
			match: "\\b(?:\\d{1,3}\\.){3}(?:\\d{1,3}|x)(?:/\\d+)?\\b|\\b\\d+\\b",
		},
		{ name: "keyword.operator", match: "[→↓↑←│├└─=]+" },
		{
			name: "keyword.control",
			match: "\\b(?:Error|Warning|Active|Loaded|default|via|dev|src|lookup)\\b",
		},
		{
			name: "entity.name.function",
			match: "\\b(?:eth\\d+|[a-z]+(?:\\.[a-z0-9_]+)+)\\b",
		},
	],
};

export const detectBlogLanguage = definePlugin({
	name: "Blog code languages",
	hooks: {
		preprocessLanguage({ codeBlock }) {
			const { language, code } = codeBlock;
			if (
				language === "text" &&
				/[→↑↓←│]|\b\d+\.\d+\.\d+\.|^(?:net\.|Error:|Warning:|Active:|Loaded:|Chain |\*nat|-A )/m.test(
					code,
				)
			) {
				codeBlock.language = "output";
				return;
			}
			if (language && language !== "plaintext") return;
			const first = code.replace(/^(?:\s*#.*\n)*/, "").trimStart();
			if (/^(?:const|let|var)\s+\w+\s*=/.test(first)) {
				codeBlock.language = "javascript";
			} else if (
				/^(?:sudo|wget|curl|export|git|apt|dpkg|echo|nano|acme\.sh|systemctl|reboot|lspci|intel_gpu_top)(?:\s|$)/.test(
					first,
				)
			) {
				codeBlock.language = "bash";
			} else if (/^\[\w+@[^\]]+\]\s*#\s/.test(first)) {
				codeBlock.language = "shellsession";
			}
		},
	},
});
