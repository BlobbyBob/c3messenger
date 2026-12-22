import { html, svg, type SVGTemplateResult, type TemplateResult } from "lit";

export type MessengerIconName =
  | "swirl"
  | "square2"
  | "square3"
  | "icon-10"
  | "star"
  | "arrow-left"
  | "box-fairydust";

export function messengerIcon(name: MessengerIconName): TemplateResult {
  switch (name) {
    case "swirl":
      return createIcon(
        name,
        "0 0 60.2 56.9",
        svg`<path
          fill="currentColor"
          d="M34.8,56.9c-1,0-2.1,0-3.2-.2-5.8-.7-10.7-3.4-14.3-7.7s-5.2-9.8-4.9-15.6c.2-5.5,2.4-10.7,5.9-14.3.7-.7,7.1-6.9,15.9-5.3,3.5.6,6.9,2.5,9.5,5.2,2.8,2.8,4.3,6.4,4.5,10,0,.8.2,8.6-5.9,12.1-2.3,1.3-5.1,1.9-7.8,1.7-3.2-.4-5.8-1.8-7.1-4.2-2.4-4.1-.2-8.8.3-9.7l4.8,2.6c-.5.9-1.2,3-.4,4.3,1.1,1.9,5.1,1.9,7.4.6,3.4-2,3.2-7,3.2-7.2-.2-4.6-4.5-9.1-9.5-10-6.1-1.2-10.8,3.6-11,3.8-2.6,2.6-4.2,6.5-4.4,10.7-.2,4.4,1.1,8.7,3.8,11.9,5.6,6.8,15.7,7,22.4,3.8,9.8-4.9,11.2-17,10.5-23.3-.3-2.8-2-12-10.2-17.3-9.5-6.1-21.9-3.1-29.2,3-8.5,7.1-9.5,17.6-9.6,20.6L0,32.2c.1-3.6,1.3-16,11.6-24.6C16.3,3.7,22.2,1.1,28.4.3c6.9-.9,13.4.4,18.8,3.9,10.3,6.5,12.4,17.9,12.7,21.2.6,5.1,0,10.7-1.8,15.4-2.3,6.1-6.3,10.8-11.7,13.5-3.5,1.7-7.6,2.6-11.6,2.6h0Z"
        />`,
      );
    case "square2":
      return createIcon(
        name,
        "0 0 54.1 54.1",
        svg`<polygon
            fill="currentColor"
            points="27.1 0 54.1 27.1 54.1 0 27.1 0"
          />
          <polygon
            fill="currentColor"
            points="54.1 54.1 54.1 27.1 27.1 54.1 54.1 54.1"
          />
          <polygon
            fill="currentColor"
            points="0 0 0 27.1 27.1 0 0 0"
          />
          <polygon
            fill="currentColor"
            points="0 54.1 27.1 54.1 0 27.1 0 54.1"
          />`,
      );
    case "square3":
      return createIcon(
        name,
        "0 0 45.8 43.3",
        svg`<path
            fill="currentColor"
            d="M43.4,2.4v38.6H2.4V2.4H43.4ZM45.8,0H0v43.3h45.8V0H45.8Z"
          />
          <polygon
            fill="currentColor"
            points="22.9 7.3 26.5 18.3 38 18.3 28.6 25 32.2 36 22.9 29.2 13.6 36 17.1 25 7.8 18.3 19.3 18.3 22.9 7.3"
          />`,
      );
    case "icon-10":
      return createIcon(
        name,
        "0 0 54.7 52",
        svg`<polygon
            fill="var(--40c3-pale)"
            points="0 26 27.3 52 27.3 0 0 26"
          />
          <polygon
            fill="var(--40c3-green)"
            points="54.7 26 27.3 0 27.3 52 54.7 26"
          />
          <path
            fill="var(--40c3-pale)"
            d="M36.1,31.9c-2.5,0-4.6-2.8-4.6-6.3s2.1-6.3,4.6-6.3,4.7,2.8,4.7,6.3S38.7,31.9,36.1,31.9ZM36.1,20.9c-1.7,0-3.1,2.1-3.1,4.7s1.4,4.7,3.1,4.7,3.1-2.2,3.1-4.7S37.8,20.9,36.1,20.9Z"
          />
          <rect
            fill="var(--40c3-ink)"
            x="13.5"
            y="24"
            width="9.4"
            height="4"
          />`,
      );
    case "star":
      return createIcon(
        name,
        "0 0 54.1 54.1",
        svg`<polygon
          fill="currentColor"
          points="27.1 0 34.4 19.8 54.1 27.1 34.4 34.4 27.1 54.1 19.8 34.4 0 27.1 19.8 19.8 27.1 0"
        />`,
      );
    case "arrow-left":
      return createIcon(
        name,
        "0 0 83.9 47.6",
        svg`<g transform="rotate(180 41.95 23.8)">
          <polygon
            fill="currentColor"
            points="60 0 56.5 3.5 73.9 21 0 21 0 26 74.5 26 56.5 44.1 60 47.6 83.9 23.7 60 0"
          />
        </g>`,
      );
    case "box-fairydust":
      return createIcon(
        name,
        "9 12 72 100",
        svg`<path
          fill="currentColor"
          d="M32.3,76.8l1.3-1.2.3,1.8c0,.4.1.9.2,1.3v.2s0,.3,0,.3c-.5,1.6-.9,3.1-1.3,4.7-2.2,8.1-3.5,16.4-4,24.8,3.5-7.1,7.6-13.9,12.2-20.4l.5-.6,4.4,1.8c1.2-.7,3.9-2.4,7.3-5l1.4-1.1.2,1.8c.3,2.8.5,5.6.5,8.5.1,8.8-1.3,17.6-4.1,26.1,4.9-5.9,10.9-15.3,12.6-27.9.8-5.5.7-11-.3-16.5v-.4c0,0,.3-.4.3-.4,8.6-9.9,13.4-20.9,14.1-32.7.7-12.1-3-22.2-6.5-28.8-6.8,2.2-18.8,7.5-27.7,19.4-6.5,8.5-10,18.7-10.6,30.1v.5s-.4.3-.4.3c-4.5,3.5-8.4,7.7-11.5,12.4-7.1,10.7-8.9,21.7-9.1,29.3,3.5-8.3,8.3-15.7,14.2-22.3,1.9-2.1,3.9-4.1,6-6h0ZM69.6,16.4c-3,3.4-5.4,7.4-7.1,11.6l-2.8-1.5C62.5,22.6,65.8,19.1,69.6,16.4ZM46.9,35c1.9-4.5,6.9-6.6,11.1-4.8,4.2,1.8,6,6.9,4,11.3-1.9,4.5-6.9,6.6-11,4.8C46.8,44.5,44.9,39.4,46.9,35ZM47.2,48.5l2.8,1.5c-4.6,7.1-7.1,15.6-6.7,24.1-.3-2.1-.5-4.3-.5-6.5C42.8,61,44.4,54.5,47.2,48.5Z"
        />`,
      );
  }
}

function createIcon(
  name: MessengerIconName,
  viewBox: string,
  content: SVGTemplateResult,
): TemplateResult {
  return html`<svg
    class="messenger-icon"
    data-icon=${name}
    viewBox=${viewBox}
    aria-hidden="true"
    focusable="false"
  >
    ${content}
  </svg>`;
}
