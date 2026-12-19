import React, { useEffect, useId, type RefObject, useState, useRef, type CSSProperties, type ReactNode, useLayoutEffect, Suspense, type FormEvent } from "react";
import * as THREE from "three";
import { TextGeometry } from "three/addons/geometries/TextGeometry.js";
import { FontLoader } from "three/addons/loaders/FontLoader.js";
import { gsap } from "gsap";
import { ArrowUpRight, ArrowRight, Check } from "lucide-react";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

/**
 * Liquid Glass Wordmark Footer.
 * Supply groups, copy, branding and an optional onSubscribe callback.
 * Glass properties: blur 0..40, opacity .04..0.95, saturation .5..2,
 * tint hex, edge 0..1, distortion 0..60. motionIntensity and rippleStrength: 0..1.5.
 */
const footerStyles = `.lgwf{--g-ink: var(--color-foreground, CanvasText);--g-muted: color-mix(in srgb, var(--g-ink) 78%, transparent);--g-solid: var(--color-card, Canvas);--g-legibility: transparent;--glass-accent: var(--color-primary, #c5f36a);color:var(--g-ink);font:inherit;isolation:isolate}
.lgwf[data-theme=light]{color-scheme:light;--g-ink:#17261d;--g-muted:#2b3b30;--g-solid:#f2f2e9;--g-legibility:transparent}
.lgwf[data-theme=dark]{color-scheme:dark;--g-ink:#f4f6f1;--g-muted:#b8c2ba;--g-solid:#121815;--g-legibility:transparent}
.lgwf *,.lgwf *:before,.lgwf *:after{box-sizing:border-box}
.lgwf a{color:inherit;text-decoration:none}
.lgwf button,.lgwf input{font:inherit;color:inherit}
.lgwf button{cursor:pointer}
.lgwf button:disabled,.lgwf input:disabled{cursor:wait;opacity:.55}
.lgwf svg:not(.g-footer-rim){width:20px;height:20px;stroke-width:1.65;flex-shrink:0}
.lgwf :focus-visible{outline:2px solid var(--glass-accent);outline-offset:4px}
.lgwf ::selection{background:var(--glass-accent);color:#0c120d}
.lgwf input{caret-color:var(--glass-accent)}
.g-material{position:relative;background:linear-gradient(var(--glass-support,transparent),var(--glass-support,transparent)),linear-gradient(145deg,rgb(255 255 255 / .11),transparent 36%,rgb(255 255 255 / .015) 67%,rgb(255 255 255 / .06)),color-mix(in srgb,var(--glass-tint) calc(var(--glass-opacity) * 100%),transparent);-webkit-backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-saturation));backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-saturation)) var(--glass-refraction,blur(0px));box-shadow:inset 0 1px 1px rgb(255 255 255 / calc(var(--glass-edge) * .58)),inset 1px 0 2px rgb(255 255 255 / calc(var(--glass-edge) * .2)),inset -1px -1px 2px rgb(255 255 255 / calc(var(--glass-edge) * .35)),inset 0 -5px 8px #0d120f2f,0 20px 44px -18px rgba(0,0,0,.85)}
.g-footer-bottom{position:relative;z-index:2}
.g-visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.lgwf footer.g-footer{position:relative;display:block;padding:0 0 16px;border-top:0;border-radius:28px}
.lgwf[data-theme=light] .g-footer{--g-ink:#0f172a;--g-muted:#475569;--g-solid:#ffffff}
.lgwf[data-theme=light] .g-material{box-shadow:inset 0 1px 1px rgb(255 255 255 / 0.95),inset 0 -1px 2px rgba(15,23,42,0.06),0 20px 44px -18px rgba(15,23,42,0.16)}
.g-footer-frame{position:relative;container:glass-footer / inline-size}
.g-footer-liquid{overflow:visible}
.g-footer-surface{position:absolute;inset:-32px;pointer-events:none;box-shadow:none;border-radius:0}
.g-footer-pointer-lens{position:absolute;inset:0 auto auto 0;width:32px;height:32px;border-radius:50%;pointer-events:none;opacity:0;z-index:4;--glass-opacity:.015;--glass-blur:1px;--glass-saturation:1.15;--glass-support:transparent;--glass-edge:.9;--glass-distortion:18;background:radial-gradient(ellipse at 28% 20%,rgb(255 255 255 / .24),transparent 35%),radial-gradient(ellipse at 72% 85%,rgb(255 255 255 / .1),transparent 40%);border:1px solid rgb(255 255 255 / .52);box-shadow:inset 0 1px 1px #ffffffb3,inset 0 -1px 1px #241d132e,0 3px 8px #0000001f}
.g-footer-rim{position:absolute;width:calc(100% + 64px)!important;height:calc(100% + 64px)!important;max-width:none!important;max-height:none!important;inset:-32px;pointer-events:none;z-index:3}
.g-footer-rim>path{fill:none;stroke:rgb(255 255 255 / calc(var(--glass-edge) * .55));stroke-width:1.1px}
.g-footer-ripple circle{fill:none;stroke-width:1.4px}
.g-footer-ripple-highlight{stroke:#c5f36ab8}
.g-footer-ripple-shadow{stroke:#090d0b88}
.g-footer-content{display:grid;grid-template-columns:minmax(250px,.9fr) minmax(0,1.5fr);gap:40px;padding:38px 36px 8px;position:relative;z-index:2;align-items:start}
.g-footer-intro{min-width:0}
.g-footer-brand{display:inline-flex;align-items:center;gap:9px;font-size:13px;font-weight:750;letter-spacing:.08em}
.g-footer-brand-icon{display:grid;place-items:center;width:26px;height:26px}
.g-footer-brand-icon svg,.g-footer-brand-icon img{width:26px;height:26px;object-fit:contain}
.g-footer-intro h2{font-size:clamp(24px,2.7vw,34px);font-weight:680;line-height:1.14;letter-spacing:-.035em;max-width:13em;text-wrap:balance;margin:18px 0 10px;color:var(--g-ink)}
.g-footer-intro>p{font-size:14px;line-height:1.58;color:var(--g-muted);margin:0;max-width:34ch}
.g-footer-form{margin-top:18px;width:100%;max-width:380px}
.g-footer-input{display:flex;align-items:center;border-radius:30px;background:rgba(10,14,12,.58);border:1px solid rgba(255,255,255,.14);box-shadow:inset 0 1px 3px rgba(0,0,0,.36);padding:4px}
.lgwf[data-theme=light] .g-footer-input{background:rgba(255,255,255,.88);border:1px solid rgba(15,23,42,.14);box-shadow:inset 0 1px 2px rgba(15,23,42,.06)}
.g-footer-input input{min-width:0;flex:1;background:none;border:0;padding:0 14px;font-size:13px;height:38px;outline-offset:-2px;color:var(--g-ink)}
.g-footer-input input::placeholder{color:var(--g-muted);opacity:.85}
.lgwf .g-footer-input button{background:var(--glass-accent);color:var(--g-accent-ink, #0c120d);border:0;width:44px;height:34px;display:grid;place-items:center;border-radius:30px;transition:transform .16s ease,opacity .16s ease}
.g-footer-input button:hover{opacity:.9;transform:scale(1.03)}
.g-footer-form>small{font-size:11.5px;line-height:1.5;display:block;color:var(--g-muted);margin-top:9px}
.g-footer-status{min-height:16px;font-size:12px;margin:6px 0 0;color:var(--glass-accent)}
.g-footer-links{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px;padding:24px 28px;border-radius:20px;margin-top:4px;--glass-opacity:.38;--glass-tint:#141b18;border:1px solid rgba(255,255,255,.09)}
.lgwf[data-theme=light] .g-footer-links{--glass-opacity:.78;--glass-tint:#ffffff;border:1px solid rgba(15,23,42,.1)}
.lgwf .g-footer-links nav{display:block;gap:0}
.g-footer-links h3{font-size:12px;font-weight:700;letter-spacing:.03em;margin:0 0 12px;color:var(--g-muted)}
.g-footer-links a{font-size:13.5px;line-height:1.4;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 0;color:var(--g-ink);transition:color .18s ease}
.g-footer-links a:hover{color:var(--glass-accent);text-decoration:underline;text-underline-offset:4px}
.g-footer-links a svg{width:12px;height:12px;opacity:.35;transition:opacity .2s,transform .2s}
.g-footer-links a:hover svg{opacity:1;transform:translate(1px,-1px)}
.g-wordmark-canvas{height:clamp(160px,22vw,290px);width:100%;position:relative;cursor:default;filter:drop-shadow(0 16px 14px rgba(0,0,0,.45))}
.lgwf[data-theme=light] .g-wordmark-canvas{filter:drop-shadow(0 14px 18px rgba(15,23,42,.12))}
.g-wordmark-canvas canvas{display:block;max-width:100%}
.g-wordmark-fallback{display:flex;width:100%;height:100%;align-items:center;justify-content:center;font-size:clamp(60px,17vw,220px);font-weight:850;letter-spacing:-.04em;color:color-mix(in srgb,var(--g-ink) 38%,transparent);text-shadow:0 2px 0 rgba(255,255,255,.15),0 10px 18px rgba(0,0,0,.5)}
.g-footer-bottom{display:flex;align-items:center;justify-content:space-between;padding:12px 36px 4px;font-size:12px;color:var(--g-ink);gap:15px}
.g-footer-bottom>span{background:rgba(10,14,12,.52);border:1px solid rgba(255,255,255,.1);border-radius:20px;padding:6px 12px;color:var(--g-muted)}
.lgwf[data-theme=light] .g-footer-bottom>span{background:rgba(255,255,255,.82);border:1px solid rgba(15,23,42,.1)}
.g-footer-bottom>span:last-child{display:flex;gap:8px;align-items:center}
.g-footer-dot{width:6px;height:6px;border-radius:50%;background:var(--glass-accent)}
.g-footer-status:empty{display:none}
@container glass-footer (max-width:740px){
  .lgwf footer.g-footer{border-radius:24px}
  .g-footer-content{grid-template-columns:1fr;gap:22px;padding:24px 20px 0}
  .g-footer-intro h2{font-size:25px;margin-top:14px}
  .g-footer-links{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;padding:18px}
  .g-wordmark-canvas{height:140px;margin-top:8px}
  .g-footer-bottom{padding:14px 20px 4px;font-size:11.5px;flex-wrap:wrap;gap:10px}
}
@container glass-footer (max-width:560px){
  .g-footer-surface{inset:0;border-radius:22px}
  .g-footer-rim,.g-footer-pointer-lens{display:none}
  .lgwf footer.g-footer{border-radius:22px;border:1px solid rgba(255,255,255,.18);padding-bottom:14px}
  .lgwf[data-theme=light] footer.g-footer{border-color:rgba(15,23,42,.1)}
  .g-footer-content{padding:20px 16px 0;gap:18px}
  .g-footer-intro h2{font-size:22px;margin-top:12px}
  .g-footer-intro>p{font-size:13.5px}
  .g-footer-input input{font-size:16px;height:40px}
  .lgwf .g-footer-input button{width:44px;height:38px}
  .g-footer-links{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 12px;padding:16px}
  .g-footer-links a{min-height:36px;padding:6px 0;font-size:13px}
  .g-wordmark-canvas{height:108px;margin-top:6px}
  .g-footer-bottom{padding:10px 16px 2px;gap:8px}
  .g-footer-bottom>span{font-size:11px;padding:5px 10px}
}
@media (max-width:360px){
  .g-footer-links{grid-template-columns:1fr;gap:12px}
}
@media(prefers-reduced-motion:reduce){.lgwf *,.lgwf *:before,.lgwf *:after{transition-duration:0s!important;animation-duration:0s!important;scroll-behavior:auto!important}}
@media(prefers-reduced-transparency:reduce){.lgwf .g-material{background:var(--g-solid);backdrop-filter:none;-webkit-backdrop-filter:none}}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.lgwf .g-material{background:var(--g-solid)}}`;

/* Embedded Helvetiker Bold font data */
const typeface = { "glyphs": { "0": { "x_min": 51, "x_max": 779, "ha": 828, "o": "m 415 -26 q 142 129 242 -26 q 51 476 51 271 q 141 825 51 683 q 415 984 242 984 q 687 825 585 984 q 779 476 779 682 q 688 131 779 271 q 415 -26 587 -26 m 415 137 q 529 242 485 137 q 568 477 568 338 q 530 713 568 619 q 415 821 488 821 q 303 718 344 821 q 262 477 262 616 q 301 237 262 337 q 415 137 341 137 " }, "1": { "x_min": 197.609375, "x_max": 628, "ha": 828, "o": "m 628 0 l 434 0 l 434 674 l 197 674 l 197 810 q 373 837 318 810 q 468 984 450 876 l 628 984 l 628 0 " }, "2": { "x_min": 64, "x_max": 764, "ha": 828, "o": "m 764 685 q 675 452 764 541 q 484 325 637 415 q 307 168 357 250 l 754 168 l 754 0 l 64 0 q 193 301 64 175 q 433 480 202 311 q 564 673 564 576 q 519 780 564 737 q 416 824 475 824 q 318 780 358 824 q 262 633 270 730 l 80 633 q 184 903 80 807 q 415 988 276 988 q 654 907 552 988 q 764 685 764 819 " }, "6": { "x_min": 57, "x_max": 771, "ha": 828, "o": "m 744 734 l 544 734 q 500 802 533 776 q 425 828 466 828 q 315 769 359 828 q 264 571 264 701 q 451 638 343 638 q 691 537 602 638 q 771 315 771 449 q 683 79 771 176 q 420 -29 586 -29 q 134 123 227 -29 q 57 455 57 250 q 184 865 57 721 q 452 988 293 988 q 657 916 570 988 q 744 734 744 845 m 426 128 q 538 178 498 128 q 578 300 578 229 q 538 422 578 372 q 415 479 493 479 q 303 430 342 479 q 264 313 264 381 q 308 184 264 240 q 426 128 352 128 " }, "A": { "x_min": 0, "x_max": 966.671875, "ha": 1069, "o": "m 966 0 l 747 0 l 679 208 l 286 208 l 218 0 l 0 0 l 361 1013 l 600 1013 l 966 0 m 623 376 l 480 810 l 340 376 l 623 376 " }, "F": { "x_min": 0, "x_max": 706.953125, "ha": 778, "o": "m 706 837 l 206 837 l 206 606 l 645 606 l 645 431 l 206 431 l 206 0 l 0 0 l 0 1013 l 706 1013 l 706 837 " }, "L": { "x_min": 0, "x_max": 704.171875, "ha": 763, "o": "m 704 0 l 0 0 l 0 1013 l 208 1013 l 208 186 l 704 186 l 704 0 " }, "O": { "x_min": 0, "x_max": 994, "ha": 1094, "o": "m 497 -29 q 133 127 272 -29 q 0 505 0 277 q 131 883 0 733 q 497 1040 270 1040 q 860 883 721 1040 q 994 505 994 733 q 862 127 994 277 q 497 -29 723 -29 m 497 154 q 710 266 631 154 q 780 506 780 365 q 710 745 780 647 q 497 857 631 857 q 283 747 361 857 q 213 506 213 647 q 282 266 213 365 q 497 154 361 154 " }, "R": { "x_min": 0, "x_max": 836.109375, "ha": 947, "o": "m 836 0 l 608 0 q 588 53 596 20 q 581 144 581 86 q 581 179 581 162 q 581 215 581 197 q 553 345 581 306 q 428 393 518 393 l 208 393 l 208 0 l 0 0 l 0 1013 l 491 1013 q 720 944 630 1013 q 819 734 819 869 q 778 584 819 654 q 664 485 738 513 q 757 415 727 463 q 794 231 794 358 l 794 170 q 800 84 794 116 q 836 31 806 51 l 836 0 m 462 838 l 208 838 l 208 572 l 452 572 q 562 604 517 572 q 612 704 612 640 q 568 801 612 765 q 462 838 525 838 " }, "S": { "x_min": 0, "x_max": 826, "ha": 915, "o": "m 826 306 q 701 55 826 148 q 423 -29 587 -29 q 138 60 255 -29 q 0 318 13 154 l 208 318 q 288 192 216 238 q 437 152 352 152 q 559 181 506 152 q 623 282 623 217 q 466 411 623 372 q 176 487 197 478 q 18 719 18 557 q 136 958 18 869 q 399 1040 244 1040 q 670 956 561 1040 q 791 713 791 864 l 591 713 q 526 826 583 786 q 393 866 469 866 q 277 838 326 866 q 218 742 218 804 q 374 617 218 655 q 667 542 646 552 q 826 306 826 471 " }, "W": { "x_min": 0, "x_max": 1291.671875, "ha": 1399, "o": "m 1291 1013 l 1002 0 l 802 0 l 645 777 l 490 0 l 288 0 l 0 1013 l 215 1013 l 388 298 l 534 1012 l 757 1013 l 904 299 l 1076 1013 l 1291 1013 " }, "Y": { "x_min": 0, "x_max": 836, "ha": 931, "o": "m 836 1013 l 532 376 l 532 0 l 322 0 l 322 376 l 0 1013 l 208 1013 l 427 576 l 626 1013 l 836 1013 " }, "a": { "x_min": 0, "x_max": 700, "ha": 786, "o": "m 700 0 l 488 0 q 465 93 469 45 q 365 5 427 37 q 233 -26 303 -26 q 65 37 130 -26 q 0 205 0 101 q 120 409 0 355 q 343 452 168 431 q 465 522 465 468 q 424 588 465 565 q 337 611 384 611 q 250 581 285 611 q 215 503 215 552 l 26 503 q 113 707 26 633 q 328 775 194 775 q 538 723 444 775 q 657 554 657 659 l 657 137 q 666 73 657 101 q 700 33 675 45 l 700 0 m 465 297 l 465 367 q 299 322 358 340 q 193 217 193 287 q 223 150 193 174 q 298 127 254 127 q 417 175 370 127 q 465 297 465 224 " }, "c": { "x_min": 0, "x_max": 751.390625, "ha": 828, "o": "m 751 282 q 625 58 725 142 q 384 -26 526 -26 q 107 84 215 -26 q 0 366 0 195 q 98 651 0 536 q 370 774 204 774 q 616 700 518 774 q 751 486 715 626 l 536 486 q 477 570 516 538 q 380 607 434 607 q 248 533 298 607 q 204 378 204 466 q 242 219 204 285 q 377 139 290 139 q 483 179 438 139 q 543 282 527 220 l 751 282 " }, "e": { "x_min": 0, "x_max": 708, "ha": 808, "o": "m 708 321 l 207 321 q 254 186 207 236 q 362 141 298 141 q 501 227 453 141 l 700 227 q 566 36 662 104 q 362 -26 477 -26 q 112 72 213 -26 q 0 369 0 182 q 95 683 0 573 q 358 793 191 793 q 619 677 531 793 q 708 321 708 561 m 501 453 q 460 571 501 531 q 353 612 420 612 q 247 570 287 612 q 207 453 207 529 l 501 453 " }, "i": { "x_min": 14, "x_max": 214, "ha": 326, "o": "m 214 830 l 14 830 l 14 1013 l 214 1013 l 214 830 m 214 0 l 14 0 l 14 748 l 214 748 l 214 0 " }, "l": { "x_min": 41, "x_max": 240, "ha": 363, "o": "m 240 0 l 41 0 l 41 1013 l 240 1013 l 240 0 " }, "n": { "x_min": 0, "x_max": 669, "ha": 782, "o": "m 669 0 l 469 0 l 469 452 q 442 553 469 513 q 352 601 412 601 q 245 553 290 601 q 200 441 200 505 l 200 0 l 0 0 l 0 748 l 194 748 l 194 659 q 289 744 230 713 q 416 775 349 775 q 600 700 531 775 q 669 509 669 626 l 669 0 " }, "o": { "x_min": 0, "x_max": 764, "ha": 871, "o": "m 380 -26 q 105 86 211 -26 q 0 371 0 199 q 104 660 0 545 q 380 775 209 775 q 658 659 552 775 q 764 371 764 544 q 658 86 764 199 q 380 -26 552 -26 m 379 141 q 515 216 466 141 q 557 373 557 280 q 515 530 557 465 q 379 607 466 607 q 245 530 294 607 q 204 373 204 465 q 245 217 204 282 q 379 141 294 141 " }, "r": { "x_min": 0, "x_max": 431.9375, "ha": 513, "o": "m 431 564 q 269 536 320 564 q 200 395 200 498 l 200 0 l 0 0 l 0 748 l 183 748 l 183 618 q 285 731 224 694 q 431 768 345 768 l 431 564 " }, "s": { "x_min": 0, "x_max": 681, "ha": 775, "o": "m 681 229 q 568 33 681 105 q 340 -29 471 -29 q 107 39 202 -29 q 0 245 0 114 l 201 245 q 252 155 201 189 q 358 128 295 128 q 436 144 401 128 q 482 205 482 166 q 363 284 482 255 q 143 348 181 329 q 25 533 25 408 q 129 716 25 647 q 340 778 220 778 q 554 710 465 778 q 658 522 643 643 l 463 522 q 419 596 458 570 q 327 622 380 622 q 255 606 290 622 q 221 556 221 590 q 339 473 221 506 q 561 404 528 420 q 681 229 681 344 " }, "w": { "x_min": 0, "x_max": 1056.953125, "ha": 1150, "o": "m 1056 749 l 848 0 l 647 0 l 527 536 l 412 0 l 211 0 l 0 749 l 202 749 l 325 226 l 429 748 l 633 748 l 740 229 l 864 749 l 1056 749 " }, "y": { "x_min": 0, "x_max": 738.890625, "ha": 828, "o": "m 738 749 l 444 -107 q 361 -238 413 -199 q 213 -277 308 -277 q 156 -275 176 -277 q 120 -271 131 -271 l 120 -110 q 147 -113 134 -111 q 179 -116 161 -116 q 247 -91 226 -116 q 269 -17 269 -67 q 206 173 269 -4 q 84 515 162 301 q 0 749 41 632 l 218 749 l 376 207 l 529 749 l 738 749 " }, " ": { "x_min": 0, "x_max": 0, "ha": 375 } }, "cssFontWeight": "bold", "ascender": 1216, "underlinePosition": -100, "cssFontStyle": "normal", "boundingBox": { "yMin": -333, "xMin": -162, "yMax": 1216, "xMax": 1681 }, "resolution": 1000, "descender": -334, "familyName": "Helvetiker", "lineHeight": 1549, "underlineThickness": 50 };

function useGlassOptics(scope: RefObject<HTMLDivElement | null>) {
  const key = useId().replace(/[^a-zA-Z0-9]/g, "");
  useEffect(() => {
    const root = scope.current;
    if (!root) return;
    const supportsSVGBackdrop = /Chrome|Chromium|Edg/.test(navigator.userAgent) && !/CriOS/.test(navigator.userAgent);
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "0"); svg.setAttribute("height", "0"); svg.setAttribute("aria-hidden", "true");
    svg.style.position = "absolute"; svg.style.pointerEvents = "none";
    const defs = document.createElementNS(ns, "defs"); svg.append(defs); root.append(svg);
    const surfaces = Array.from(root.querySelectorAll<HTMLElement>('.g-material:not([data-glass-optics="elastic"])'));

    const sizes = new Map<HTMLElement, string>();
    const timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
    const build = (el: HTMLElement) => {
      if (!supportsSVGBackdrop) return;
      const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
      if (!w || !h) return;
      const style = getComputedStyle(el);
      const strength = parseFloat(style.getPropertyValue("--glass-distortion")) || 0;
      const index = surfaces.indexOf(el), id = `glass-optics-${key}-${index}`;
      const signature = [w, h, strength].join(":");
      if (sizes.get(el) === signature) return;
      sizes.set(el, signature);
      defs.querySelector(`[id="${id}"]`)?.remove();
      const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 26, w / 2, h / 2);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(w * 0.5));
      canvas.height = Math.max(1, Math.ceil(h * 0.5));
      const ctx = canvas.getContext("2d"); if (!ctx) return;
      const pixels = ctx.createImageData(canvas.width, canvas.height), data = pixels.data;
      const rect = (x: number, y: number, hw: number, hh: number, r: number) => {
        const qx = Math.abs(x) - hw + r, qy = Math.abs(y) - hh + r;
        return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      };
      const distance = (x: number, y: number) => rect(x - w / 2, y - h / 2, w / 2, h / 2, radius);
      const bevel = Math.min(18, h * 0.25);
      for (let py = 0; py < canvas.height; py++) for (let px = 0; px < canvas.width; px++) {
        const x = (px + 0.5) * w / canvas.width, y = (py + 0.5) * h / canvas.height, d = distance(x, y);
        const bend = d < 0 ? Math.sin(Math.min(1, -d / bevel) * Math.PI) : 0;
        const nx = (distance(x + 1, y) - distance(x - 1, y)) * 0.5, ny = (distance(x, y + 1) - distance(x, y - 1)) * 0.5;
        const len = Math.hypot(nx, ny) || 1, i = (py * canvas.width + px) * 4;
        data[i] = 128 + nx / len * bend * 110; data[i + 1] = 128 + ny / len * bend * 110; data[i + 2] = 128; data[i + 3] = 255;
      }
      ctx.putImageData(pixels, 0, 0);
      const filter = document.createElementNS(ns, "filter");
      Object.entries({ id, x: "0", y: "0", width: "100%", height: "100%", "color-interpolation-filters": "sRGB" }).forEach(([k, v]) => filter.setAttribute(k, v));
      const map = document.createElementNS(ns, "feImage");
      Object.entries({ href: canvas.toDataURL(), width: "100%", height: "100%", preserveAspectRatio: "none", result: "lens" }).forEach(([k, v]) => map.setAttribute(k, v));
      const displacement = document.createElementNS(ns, "feDisplacementMap");
      Object.entries({ in: "SourceGraphic", in2: "lens", scale: String(strength), xChannelSelector: "R", yChannelSelector: "G" }).forEach(([k, v]) => displacement.setAttribute(k, v));
      filter.append(map, displacement); defs.append(filter);
      el.style.setProperty("--glass-refraction", `url(#${id})`); el.dataset.refraction = "rim";
    };
    const queue = (el: HTMLElement, delay = 80) => {
      clearTimeout(timers.get(el)); timers.set(el, setTimeout(() => build(el), delay));
    };
    const resize = new ResizeObserver(entries => entries.forEach(entry => queue(entry.target as HTMLElement)));
    surfaces.forEach(el => { build(el); resize.observe(el); });
    const changes = new MutationObserver(() => surfaces.forEach(el => queue(el, 0)));
    changes.observe(root, { attributes: true, attributeFilter: ["style", "data-theme"] });
    return () => {
      resize.disconnect(); changes.disconnect(); timers.forEach(clearTimeout);
      svg.remove();
      surfaces.forEach(el => { el.style.removeProperty("--glass-refraction"); delete el.dataset.refraction; });
    };
  }, [scope, key]);
}

type GlassSettings = {
  blur: number;
  opacity: number;
  saturation: number;
  tint: string;
  edge: number;
  distortion: number;
};

const defaultGlass: GlassSettings = {
  blur: 14,
  opacity: 0.22,
  saturation: 1.3,
  tint: "#16201b",
  edge: 0.72,
  distortion: 32,
};

type GlassProps = {
  glass?: Partial<GlassSettings>;
  theme?: "light" | "dark";
  accent?: string;
  motion?: boolean;
  className?: string;
  style?: CSSProperties;
};

const finiteRange = (value: number | undefined, fallback: number, min: number, max: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

function glassStyle(glass: Partial<GlassSettings> = {}, accent?: string): CSSProperties {
  const tint = glass.tint === undefined ? "var(--color-card, Canvas)" : /^#[0-9a-f]{6}$/i.test(glass.tint) ? glass.tint : defaultGlass.tint;
  const accentLight = accent && /^#[0-9a-f]{6}$/i.test(accent) && (parseInt(accent.slice(1, 3), 16) * 0.299 + parseInt(accent.slice(3, 5), 16) * 0.587 + parseInt(accent.slice(5, 7), 16) * 0.114) > 170;
  return {
    "--glass-blur": `${finiteRange(glass.blur, 14, 0, 40)}px`,
    "--glass-opacity": finiteRange(glass.opacity, 0.22, 0.04, 0.95),
    "--glass-saturation": finiteRange(glass.saturation, 1.3, 0.5, 2),
    "--glass-tint": tint,
    "--glass-edge": finiteRange(glass.edge, 0.72, 0, 1),
    "--glass-distortion": finiteRange(glass.distortion, 32, 0, 60),
    ...(accent ? { "--glass-accent": accent, "--g-accent-ink": accentLight ? "#183022" : "#f4fff5" } : {}),
  } as CSSProperties;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return reduced;
}

function GlassScope({ children, glass, theme, accent, className = "", style, motion = true }: GlassProps & { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useGlassOptics(root);
  return <div ref={root} className={`lgwf ${className}`} data-theme={theme} data-motion={motion ? "on" : "off"} style={{ ...glassStyle(glass, accent), ...style }}><style>{footerStyles}</style>{children}</div>;
}

const PADDING = 32;
type Edge = { value: number; velocity: number; target: number; center: number };
type Point = { x: number; y: number };
type Ripple = Point & { age: number; reach: number };
const RIPPLE_DURATION = 1.25;
const CONTROL_SELECTOR = "a,button,input,textarea,select,[contenteditable]";
const smoothstep = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

function GlassFooterMotion({ footerRef, clipId, reduced, intensity, rippleStrength, cursorSize = 32, showCursor = true }: {
  footerRef: RefObject<HTMLElement | null>; clipId: string; reduced: boolean; intensity: number; rippleStrength: number;
  cursorSize?: number; showCursor?: boolean;
}) {
  const diameter = Number.isFinite(cursorSize) ? Math.max(18, Math.min(cursorSize, 56)) : 32;
  const svg = useRef<SVGSVGElement>(null), clip = useRef<SVGPathElement>(null);
  const rim = useRef<SVGPathElement>(null), cursor = useRef<HTMLDivElement>(null);
  const rippleLayer = useRef<SVGGElement>(null);
  useLayoutEffect(() => {
    const footer = footerRef.current, surface = svg.current, outline = rim.current, clipping = clip.current, lens = cursor.current;
    if (!footer || !surface || !outline || !clipping || !lens) return;
    const amount = Number.isFinite(intensity) ? Math.max(0, Math.min(intensity, 1.5)) : 0;
    const strength = Number.isFinite(rippleStrength) ? Math.max(0, Math.min(rippleStrength, 1.5)) : 0;
    const enabled = !reduced && amount > 0;
    const rippleNodes = Array.from(rippleLayer.current?.querySelectorAll<SVGGElement>(".g-footer-ripple") ?? []);
    const rippleCircles = rippleNodes.map(node => Array.from(node.querySelectorAll("circle")));
    const waves: (Ripple | null)[] = rippleNodes.map(() => null);
    let nextWave = 0;
    const edges: Edge[] = Array.from({ length: 4 }, () => ({ value: 0, velocity: 0, target: 0, center: 0 }));
    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0, visible: 0, targetVisible: 0, initialized: false };
    let width = 1, height = 1, radius = 28, raf = 0, last = 0, inView = true, contact: number | null = null;
    let hasPointer = false, disposed = false;
    const round = (n: number) => Number(n.toFixed(3));
    const p = (point: Point) => (round(point.x + PADDING) + " " + round(point.y + PADDING));
    function bend(at: number, length: number, edge: Edge) {
      const taper = smoothstep((at - radius) / 26) * smoothstep((length - radius - at) / 26);
      return edge.value * Math.exp(-((at - edge.center) ** 2) / (2 * 55 * 55)) * taper;
    }
    function draw() {
      let d = "M" + p({ x: radius, y: 0 });
      function curve(point: (t: number) => Point, length: number) {
        const count = Math.max(12, Math.min(90, Math.ceil(length / 12))), step = 1 / count;
        const tangent = (t: number) => {
          const a = point(t - 0.001), b = point(t + 0.001);
          return { x: (b.x - a.x) / 0.002, y: (b.y - a.y) / 0.002 };
        };
        for (let i = 0; i < count; i++) {
          const t = i * step, a = point(t), b = point(t + step), ta = tangent(t), tb = tangent(t + step);
          d += " C" + p({ x: a.x + ta.x * step / 3, y: a.y + ta.y * step / 3 }) + " " + p({ x: b.x - tb.x * step / 3, y: b.y - tb.y * step / 3 }) + " " + p(b);
        }
      }
      curve(t => { const x = radius + t * (width - 2 * radius); return { x, y: -bend(x, width, edges[0]) }; }, width - 2 * radius);
      d += " Q" + p({ x: width, y: 0 }) + " " + p({ x: width, y: radius });
      curve(t => { const y = radius + t * (height - 2 * radius); return { x: width + bend(y, height, edges[1]), y }; }, height - 2 * radius);
      d += " Q" + p({ x: width, y: height }) + " " + p({ x: width - radius, y: height });
      curve(t => { const x = width - radius - t * (width - 2 * radius); return { x, y: height + bend(x, width, edges[2]) }; }, width - 2 * radius);
      d += " Q" + p({ x: 0, y: height }) + " " + p({ x: 0, y: height - radius });
      curve(t => { const y = height - radius - t * (height - 2 * radius); return { x: -bend(y, height, edges[3]), y }; }, height - 2 * radius);
      d += " Q" + p({ x: 0, y: 0 }) + " " + p({ x: radius, y: 0 }) + " Z";
      outline!.setAttribute("d", d); clipping!.setAttribute("d", d);
    }
    function targets() {
      const locations = [
        { at: pointer.x, out: -pointer.y, length: width },
        { at: pointer.y, out: pointer.x - width, length: height },
        { at: pointer.x, out: pointer.y - height, length: width },
        { at: pointer.y, out: -pointer.x, length: height }
      ];
      locations.forEach(({ at, out, length }, i) => {
        const edge = edges[i];
        if (hasPointer && at > radius && at < length - radius && Math.abs(out) < 75) {
          edge.center = at;
          const proximity = smoothstep(1 - Math.abs(out) / 75);
          edge.target = Math.max(-12, Math.min(22, 12 + out * 0.8)) * proximity * amount;
        } else edge.target = 0;
      });
    }
    function clearRipples() {
      waves.fill(null); rippleNodes.forEach(node => { node.style.opacity = "0"; });
    }
    function ripple(event: PointerEvent) {
      if (!enabled || strength === 0 || !inView || document.hidden || event.button !== 0 || !event.isPrimary) return;
      if (event.target instanceof Element && event.target.closest(CONTROL_SELECTOR)) return;
      const point = locate(event);
      if (point.x < 0 || point.x > width || point.y < 0 || point.y > height || !waves.length) return;
      const slot = nextWave++ % waves.length;
      waves[slot] = { ...point, age: 0, reach: Math.max(100, Math.min(270, width * 0.3)) };
      rippleNodes[slot].setAttribute("transform", `translate(${point.x + PADDING} ${point.y + PADDING})`);
      rippleNodes[slot].style.opacity = "0";
      wake();
    }
    function drawRipples(dt: number) {
      waves.forEach((wave, i) => {
        if (!wave) return;
        wave.age += dt;
        const progress = Math.min(1, wave.age / RIPPLE_DURATION);
        const r = 18 + wave.reach * (1 - (1 - progress) ** 2);
        const fadeIn = smoothstep(wave.age / 0.09);
        rippleNodes[i].style.opacity = String(Math.min(1, strength * 0.8 * fadeIn * (1 - progress) ** 1.4));
        rippleCircles[i].forEach(circle => circle.setAttribute("r", String(round(r))));
        if (progress === 1) { waves[i] = null; rippleNodes[i].style.opacity = "0"; }
      });
    }
    function tick(now: number) {
      raf = 0;
      if (disposed || !enabled || !inView || document.hidden) { last = 0; return; }
      const dt = Math.min(0.05, Math.max(0.001, (now - (last || now - 16.67)) / 1000)); last = now;
      const follow = 1 - Math.exp(-18 * dt), fade = 1 - Math.exp(-16 * dt);
      pointer.x += (pointer.targetX - pointer.x) * follow;
      pointer.y += (pointer.targetY - pointer.y) * follow;
      pointer.visible += (pointer.targetVisible - pointer.visible) * fade;
      targets();
      const steps = Math.ceil(dt / (1 / 120)), h = dt / steps;
      for (let step = 0; step < steps; step++) for (const edge of edges) {
        edge.velocity += (-260 * (edge.value - edge.target) - 18 * edge.velocity) * h;
        edge.value += edge.velocity * h;
        if (Math.abs(edge.value) > 29) { edge.value = Math.sign(edge.value) * 29; edge.velocity = 0; }
      }
      draw();
      drawRipples(dt);
      lens!.style.transform = "translate3d(" + round(pointer.x - diameter / 2) + "px," + round(pointer.y - diameter / 2) + "px,0)";
      lens!.style.opacity = String(round(pointer.visible));
      const unsettled = edges.some(e => Math.abs(e.value - e.target) > 0.015 || Math.abs(e.velocity) > 0.05)
        || Math.abs(pointer.x - pointer.targetX) + Math.abs(pointer.y - pointer.targetY) > 0.1
        || Math.abs(pointer.visible - pointer.targetVisible) > 0.002 || waves.some(Boolean);
      if (unsettled) wake();
      else {
        edges.forEach(e => { e.value = e.target; e.velocity = 0; }); draw();
        pointer.visible = pointer.targetVisible; lens!.style.opacity = String(pointer.visible);
        footer!.dataset.meniscusState = "idle"; last = 0;
      }
    }
    function wake() {
      if (enabled && inView && !document.hidden && !disposed && !raf) {
        footer!.dataset.meniscusState = "active"; raf = requestAnimationFrame(tick);
      }
    }
    function reset(immediate = false) {
      hasPointer = false; contact = null; pointer.targetVisible = 0;
      edges.forEach(e => { e.target = 0; });
      if (immediate) {
        cancelAnimationFrame(raf); raf = 0; last = 0; pointer.visible = 0; pointer.initialized = false;
        clearRipples();
        edges.forEach(e => { e.value = 0; e.velocity = 0; }); lens!.style.opacity = "0"; draw();
        footer!.dataset.meniscusState = enabled ? "idle" : "reduced";
      } else wake();
    }
    function locate(event: PointerEvent) {
      const bounds = footer!.getBoundingClientRect();
      return { x: (event.clientX - bounds.left) * width / bounds.width, y: (event.clientY - bounds.top) * height / bounds.height };
    }
    function update(event: PointerEvent) {
      if (!enabled || !inView || document.hidden) return;
      const point = locate(event);
      const near = point.x > -75 && point.x < width + 75 && point.y > -75 && point.y < height + 75;
      if (!near) { if (hasPointer) reset(); return; }
      const control = event.target instanceof Element && !!event.target.closest(CONTROL_SELECTOR);
      if (!pointer.initialized) {
        pointer.x = point.x; pointer.y = point.y; pointer.initialized = true;
      }
      pointer.targetX = point.x; pointer.targetY = point.y;
      pointer.targetVisible = showCursor ? (control ? 0.18 : 1) : 0; hasPointer = true; wake();
    }
    function move(event: PointerEvent) {
      if (event.pointerType === "touch" && event.pointerId !== contact) return;
      update(event);
    }
    function down(event: PointerEvent) {
      ripple(event);
      if (event.pointerType !== "touch") { update(event); return; }
      if (event.target instanceof Element && event.target.closest(CONTROL_SELECTOR)) return;
      const point = locate(event);
      if (point.x < -24 || point.x > width + 24 || point.y < -24 || point.y > height + 24) return;
      contact = event.pointerId; update(event);
    }
    function release(event: PointerEvent) {
      if (event.type === "pointercancel") { reset(true); return; }
      if (event.pointerId === contact) reset();
    }
    function leave(event: PointerEvent) { if (!event.relatedTarget) reset(); }
    function scroll() { if (hasPointer || waves.some(Boolean)) reset(true); }
    function visibility() { if (document.hidden) reset(true); }
    function blur() { reset(true); }
    function resize() {
      width = Math.max(1, footer!.offsetWidth); height = Math.max(1, footer!.offsetHeight);
      radius = Math.min(parseFloat(getComputedStyle(footer!).borderTopLeftRadius) || 28, width / 2, height / 2);
      surface!.setAttribute("viewBox", "0 0 " + (width + PADDING * 2) + " " + (height + PADDING * 2));
      reset(true);
    }
    const size = new ResizeObserver(resize); size.observe(footer); resize();
    const intersection = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting; if (!inView) reset(true);
    }); intersection.observe(footer);
    if (enabled) {
      window.addEventListener("pointermove", move, { passive: true });
      window.addEventListener("pointerdown", down, { passive: true });
      window.addEventListener("pointerup", release, { passive: true });
      window.addEventListener("pointercancel", release, { passive: true });
      document.addEventListener("pointerout", leave, { passive: true });
      window.addEventListener("scroll", scroll, { passive: true, capture: true });
      window.addEventListener("blur", blur);
      document.addEventListener("visibilitychange", visibility);
    }
    return () => {
      disposed = true; cancelAnimationFrame(raf); size.disconnect(); intersection.disconnect();
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", release); window.removeEventListener("pointercancel", release);
      document.removeEventListener("pointerout", leave); window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("blur", blur); document.removeEventListener("visibilitychange", visibility);
      lens.style.opacity = "0"; delete footer.dataset.meniscusState;
      clearRipples();
    };
  }, [footerRef, reduced, intensity, rippleStrength, diameter, showCursor]);
  return <>
    <svg ref={svg} className="g-footer-rim g-footer-liquid" viewBox="0 0 1064 664" preserveAspectRatio="none" aria-hidden="true">
      <defs><clipPath id={clipId} clipPathUnits="userSpaceOnUse"><path ref={clip} /></clipPath></defs>
      <g ref={rippleLayer} clipPath={`url(#${clipId})`}>
        {[0, 1, 2].map(index => <g key={index} className="g-footer-ripple" opacity="0">
          <circle className="g-footer-ripple-shadow" cy="1.5" r="0" vectorEffect="non-scaling-stroke" />
          <circle className="g-footer-ripple-highlight" r="0" vectorEffect="non-scaling-stroke" />
        </g>)}
      </g>
      <path ref={rim} className="g-footer-wave" vectorEffect="non-scaling-stroke" />
    </svg>
    <div ref={cursor} className="g-footer-pointer-lens g-material" style={{ width: diameter, height: diameter }} aria-hidden="true" />
  </>;
}

const font = new FontLoader().parse(typeface as unknown as Parameters<FontLoader["parse"]>[0]);

function FooterGlassWordmark({ text, reduced, depth = 0.3, intensity = 1, opacity = 0.22, edge = 0.72, dark = true, refractionImage, refractionTargetRef, refractionOverlay, tint = "#16201b", blur = 14 }: {
  text: string; reduced: boolean; depth?: number; intensity?: number; opacity?: number; edge?: number; dark?: boolean; refractionImage?: string; refractionTargetRef?: RefObject<HTMLElement | null>; refractionOverlay?: string; tint?: string; blur?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const refresh = useRef<() => void>(() => {});
  const optics = useRef({ opacity, edge, tint, blur, refractionOverlay });
  optics.current = { opacity, edge, tint, blur, refractionOverlay };
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" }); }
    catch { setAvailable(false); return; }
    setAvailable(true);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.setClearColor(0, 0);
    renderer.toneMapping = THREE.NoToneMapping;
    element.appendChild(renderer.domElement);
    renderer.domElement.setAttribute("aria-hidden", "true");
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(dark ? "#16201b" : "#e7dfcf");
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
    const material = new THREE.MeshPhysicalMaterial({
      color: "white", metalness: 0, roughness: 0.025, transmission: 1,
      thickness: 0.95, ior: 1.5, clearcoat: 0, envMapIntensity: 0.6,
      attenuationColor: new THREE.Color("#e8f7ee"), attenuationDistance: Infinity,
    });
    const group = new THREE.Group();
    const letters: THREE.Mesh<TextGeometry, THREE.MeshPhysicalMaterial>[] = [];
    let advance = 0;
    for (const character of (text.trim() || "Wayora").slice(0, 12)) {
      const geometry = new TextGeometry(character, { font, size: 1, depth: Math.max(0.08, Math.min(depth, 0.6)), curveSegments: 18, bevelEnabled: true, bevelSegments: 8, bevelSize: 0.035, bevelThickness: 0.065 });
      geometry.computeBoundingBox();
      const size = geometry.boundingBox!.getSize(new THREE.Vector3());
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(advance, -0.5, 0);
      advance += size.x + 0.045;
      letters.push(mesh); group.add(mesh);
    }
    group.position.x = -advance / 2;
    const pivot = new THREE.Group(); pivot.rotation.x = -0.055; pivot.add(group); scene.add(pivot);
    const colorTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 });
    const maskTarget = new THREE.WebGLRenderTarget(1, 1, { samples: 2 });
    const maskMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const composite = new THREE.Scene();
    const quadMaterial = new THREE.ShaderMaterial({
      uniforms: { color: { value: colorTarget.texture }, mask: { value: maskTarget.texture } },
      vertexShader: "varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}",
      fragmentShader: `uniform sampler2D color; uniform sampler2D mask; varying vec2 vUv;
        void main(){gl_FragColor=vec4(texture2D(color,vUv).rgb,texture2D(mask,vUv).r);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, depthTest: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMaterial); composite.add(quad);
    const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const black = new THREE.Color(0);
    let frame = 0, disposed = false;
    let photo: THREE.CanvasTexture | null = null, original: THREE.Texture | null = null;
    let environment: THREE.WebGLRenderTarget | null = null;
    const pmrem = new THREE.PMREMGenerator(renderer);
    let photograph: HTMLImageElement | null = null;
    const backdrop = document.createElement("canvas"), ctx = backdrop.getContext("2d")!;
    function render() {
      if (disposed || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0; if (disposed) return;
        renderer.setRenderTarget(colorTarget); renderer.render(scene, camera);
        const background = scene.background;
        scene.background = black; scene.overrideMaterial = maskMaterial;
        renderer.setRenderTarget(maskTarget); renderer.render(scene, camera);
        scene.background = background; scene.overrideMaterial = null;
        renderer.setRenderTarget(null); renderer.render(composite, quadCamera);
      });
    }
    function sampleBackdrop() {
      if (!photograph || !photo) return;
      const box = element!.getBoundingClientRect(), target = refractionTargetRef?.current;
      const ground = (target ?? element!).getBoundingClientRect();
      const cover = Math.max(ground.width / photograph.naturalWidth, ground.height / photograph.naturalHeight);
      const position = target ? getComputedStyle(target).backgroundPosition.split(" ") : ["50%", "50%"];
      const fraction = (value: string | undefined) => value?.endsWith("%") ? parseFloat(value) / 100 : 0.5;
      backdrop.width = Math.max(1, Math.round(box.width * 1.5));
      backdrop.height = Math.max(1, Math.round(box.height * 1.5));
      ctx.setTransform(1.5, 0, 0, 1.5, 0, 0);
      ctx.drawImage(photograph, (ground.width - photograph.naturalWidth * cover) * fraction(position[0]) - box.x + ground.x, (ground.height - photograph.naturalHeight * cover) * fraction(position[1]) - box.y + ground.y, photograph.naturalWidth * cover, photograph.naturalHeight * cover);
      if (optics.current.refractionOverlay) { ctx.fillStyle = optics.current.refractionOverlay; ctx.fillRect(0, 0, box.width, box.height); }
      photo.needsUpdate = true;
    }
    refresh.current = () => {
      material.envMapIntensity = 0.35 + optics.current.edge * 0.55;
      material.color.set("white").lerp(new THREE.Color(optics.current.tint), optics.current.opacity * 0.04);
      sampleBackdrop(); render();
    };
    if (refractionImage) new THREE.TextureLoader().load(refractionImage, texture => {
      if (disposed) { texture.dispose(); return; }
      original = texture; photograph = texture.image as HTMLImageElement;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.mapping = THREE.EquirectangularReflectionMapping;
      environment = pmrem.fromEquirectangular(texture);
      scene.environment = environment.texture;
      photo = new THREE.CanvasTexture(backdrop); photo.colorSpace = THREE.SRGBColorSpace;
      scene.background = photo;
      sampleBackdrop(); render();
    }, undefined, render);
    const resize = () => {
      const { width, height } = element.getBoundingClientRect(); if (!width || !height) return;
      renderer.setSize(width, height); const dpr = renderer.getPixelRatio();
      colorTarget.setSize(Math.round(width * dpr), Math.round(height * dpr));
      maskTarget.setSize(Math.round(width * dpr), Math.round(height * dpr));
      camera.aspect = width / height;
      camera.position.set(0, 0.035, Math.max(2.9, advance / (2 * Math.tan(THREE.MathUtils.degToRad(14)) * camera.aspect)) * 1.04 + depth + 0.15);
      camera.lookAt(0, 0, 0); camera.updateProjectionMatrix(); sampleBackdrop(); render();
    };
    const observer = new ResizeObserver(resize); observer.observe(element); resize();
    const context = gsap.context(() => {});
    const visibility = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      visibility.disconnect();
      if (reduced || intensity <= 0) return;
      context.add(() => {
        gsap.fromTo(letters.map(letter => letter.rotation), { y: -0.27 * intensity, x: 0.12 * intensity }, { y: 0, x: 0, duration: 1.4, stagger: 0.065, ease: "expo.out", onUpdate: render });
        gsap.fromTo(letters.map(letter => letter.position), { z: -0.5 * intensity }, { z: 0, duration: 1.4, stagger: 0.065, ease: "expo.out", onUpdate: render });
      });
    }, { threshold: 0.12 }); visibility.observe(element);
    const toX = gsap.quickTo(pivot.rotation, "y", { duration: 0.8, ease: "power3.out", onUpdate: render });
    const toY = gsap.quickTo(pivot.rotation, "x", { duration: 0.8, ease: "power3.out", onUpdate: render });
    const move = (event: PointerEvent) => {
      if (reduced || event.pointerType !== "mouse") return;
      const box = element.getBoundingClientRect();
      toX(((event.clientX - box.x) / box.width - 0.5) * 0.18 * intensity);
      toY(((event.clientY - box.y) / box.height - 0.5) * 0.16 * intensity);
    };
    const leave = () => { toX(0); toY(-0.055); };
    element.addEventListener("pointermove", move); element.addEventListener("pointerleave", leave);
    return () => {
      disposed = true; cancelAnimationFrame(frame); observer.disconnect(); visibility.disconnect(); context.revert();
      toX.tween.kill(); toY.tween.kill(); element.removeEventListener("pointermove", move); element.removeEventListener("pointerleave", leave);
      letters.forEach(letter => letter.geometry.dispose()); material.dispose(); photo?.dispose(); original?.dispose(); environment?.dispose(); pmrem.dispose();
      colorTarget.dispose(); maskTarget.dispose(); maskMaterial.dispose(); quad.geometry.dispose(); quadMaterial.dispose();
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); refresh.current = () => {};
    };
  }, [text, reduced, depth, intensity, dark, refractionImage, refractionTargetRef]);
  useEffect(() => refresh.current(), [opacity, edge, tint, blur, refractionOverlay]);
  return <div ref={host} className="g-wordmark-canvas" data-renderer={available ? "webgl" : "fallback"} aria-hidden="true">{!available && <span className="g-wordmark-fallback">{text}</span>}</div>;
}

gsap.registerPlugin(ScrollTrigger, useGSAP);
const Wordmark = FooterGlassWordmark;
export type GlassFooterLinkGroup = { title: string; links: { label: string; href: string }[] };
export type LiquidGlassWordmarkFooterProps = GlassProps & {
  wordmark?: string;
  brand?: string;
  brandIcon?: ReactNode;
  brandHref?: string;
  refractionImage?: string;
  refractionTargetRef?: RefObject<HTMLElement | null>;
  refractionOverlay?: string;
  title?: string;
  description?: string;
  groups: GlassFooterLinkGroup[];
  copyright?: string;
  badgeText?: string;
  onSubscribe?: (email: string) => Promise<void>;
  subscriptionNote?: string;
  depth?: number;
  motionIntensity?: number;
  /** Click/tap ripple strength, 0 to 1.5. Zero leaves the droplet and edges active. */
  rippleStrength?: number;
  /** Pointer lens diameter in pixels, clamped to 18..56. */
  cursorSize?: number;
  /** Hides the decorative lens while keeping elastic edges and ripples active. */
  showCursor?: boolean;
};

export function LiquidGlassWordmarkFooter({
  wordmark = "Wayora", brand = "WAYORA", brandIcon, brandHref = "/", refractionImage, refractionTargetRef, refractionOverlay, title = "Know more than the way.",
  description = "Street-level passing-time intelligence across Bengaluru.",
  groups, copyright, badgeText = "", onSubscribe, subscriptionNote, depth = 0.3, motionIntensity = 1, rippleStrength = 1, cursorSize = 32, showCursor = true, motion = true, ...props
}: LiquidGlassWordmarkFooterProps) {
  const root = useRef<HTMLElement>(null);
  const formId = useId();
  const clipId = "footer-glass-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [status, setStatus] = useState<"idle" | "pending" | "success" | "error">("idle");
  const reduced = useReducedMotion() || !motion;
  useGSAP(() => {
    if (reduced) return;
    gsap.from(".g-footer-content", {
      y: 14, duration: 0.8, ease: "expo.out",
      scrollTrigger: { trigger: root.current, start: "top 92%", once: true },
    });
  }, { scope: root, dependencies: [reduced], revertOnUpdate: true });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onSubscribe || status === "pending") return;
    const form = event.currentTarget;
    setStatus("pending");
    try {
      await onSubscribe(String(new FormData(form).get("email") ?? ""));
      setStatus("success");
      form.reset();
    } catch { setStatus("error"); }
  }
  return <GlassScope {...props} motion={motion}><div className="g-footer-frame">
    <footer ref={root} className="g-footer" aria-label={brand}>
      <div className="g-footer-surface g-material" data-glass-optics="elastic" aria-hidden="true" style={{ clipPath: `url(#${clipId})` }} />
      <div className="g-footer-content">
        <div className="g-footer-intro">
          <a className="g-footer-brand" href={brandHref} aria-label={brand + " home"}>{brandIcon && <span aria-hidden="true" className="g-footer-brand-icon">{brandIcon}</span>}{brand}</a>
          <h2>{title}</h2><p>{description}</p>
          {onSubscribe && <form className="g-footer-form" onSubmit={submit}>
            <label className="g-visually-hidden" htmlFor={formId}>Email address</label>
            <div className="g-footer-input"><input id={formId} name="email" type="email" placeholder="Your email address" autoComplete="email" required disabled={status === "pending"} /><button type="submit" aria-label="Join release updates" disabled={status === "pending"}>{status === "success" ? <Check /> : <ArrowRight />}</button></div>
            {subscriptionNote && <small>{subscriptionNote}</small>}
            <p className="g-footer-status" role="status">{status === "pending" ? "One moment..." : status === "success" ? "Thanks. You are on the WAYORA update list." : status === "error" ? "Please enter a valid email address." : ""}</p>
          </form>}
        </div>
        <div className="g-footer-links g-material" data-glass-light="static">{groups.map(group => <nav key={group.title} aria-label={group.title}><h3>{group.title}</h3>{group.links.map(link => {
          const isExternal = link.href.startsWith("http");
          return <a key={link.label + link.href} href={link.href} target={isExternal ? "_blank" : undefined} rel={isExternal ? "noreferrer" : undefined}>{link.label}<ArrowUpRight aria-hidden="true" /></a>;
        })}</nav>)}</div>
      </div>
      <div className="g-footer-bottom"><span>{copyright ?? brand}</span>{badgeText ? <span><span className="g-footer-dot" aria-hidden="true" />{badgeText}</span> : null}</div>
      <Suspense fallback={<div className="g-wordmark-canvas"><span className="g-wordmark-fallback">{wordmark}</span></div>}>
        <Wordmark text={wordmark} reduced={reduced} depth={depth} intensity={motionIntensity} opacity={props.glass?.opacity} edge={props.glass?.edge} dark={props.theme !== "light"} refractionImage={refractionImage} refractionTargetRef={refractionTargetRef} refractionOverlay={refractionOverlay} tint={props.glass?.tint} blur={props.glass?.blur} />
      </Suspense>
    </footer>
    <GlassFooterMotion footerRef={root} clipId={clipId} reduced={reduced} intensity={motionIntensity} rippleStrength={rippleStrength} cursorSize={cursorSize} showCursor={showCursor} />
  </div></GlassScope>;
}

export default LiquidGlassWordmarkFooter;
