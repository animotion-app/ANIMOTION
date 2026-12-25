/**
 *  Copyright (C) 2011-2012  Juho Vähä-Herttua
 *
 *  This library is free software; you can redistribute it and/or
 *  modify it under the terms of the GNU Lesser General Public
 *  License as published by the Free Software Foundation; either
 *  version 2.1 of the License, or (at your option) any later version.
 *
 *  This library is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU
 *  Lesser General Public License for more details.
 *
 *=================================================================
 * modified by fduncanh 2022, 2026 (UxPlay lib/mdnsd/dnssd_mdnsd.c)
 * includes added code authored by kgbook, 2026
 *
 * modified for ANIMOTION, Dec 2026: no announcing here. This builds the same TXT records as UxPlay's own announcer
 * (the protocol code puts them in its /info answer) and hands them, with the ports, to animotion-mirror's caller
 * (dnssd_animotion_report), which announces them itself: the car's firewall lets the phone in only on its own Wi-Fi's
 * address and a few of its ports, which a plain per-network announcer would not give the phone.
 */

#include <assert.h>
#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "compat.h"
#include "dnssd.h"
#include "dnssdint.h"
#include "global.h"
#include "utils.h"

typedef struct { unsigned char bytes[1024]; int length; } txt_t;

typedef struct dnssd_private_s {
    txt_t raop_record, airplay_record;
    char raop_name[256], airplay_name[256];
    unsigned short raop_port, airplay_port;
    int raop_registered, airplay_registered;
} dnssd_private_t;

/* the caller's hook: what to announce (set by main.c) */
void (*dnssd_animotion_report)(const char *what, const unsigned char *txt, int len, unsigned short port) = NULL;

static int txt_add(txt_t *t, const char *k, const char *v) {
    size_t kl = strlen(k), vl = strlen(v), l = kl + 1 + vl;
    if (l > 255 || t->length + 1 + (int)l > (int)sizeof t->bytes) return -1;
    t->bytes[t->length++] = (unsigned char)l;
    memcpy(t->bytes + t->length, k, kl); t->length += (int)kl;
    t->bytes[t->length++] = '=';
    memcpy(t->bytes + t->length, v, vl); t->length += (int)vl;
    return 0;
}

static int dnssd_build_raop_txt(dnssd_t *dnssd_public) {
    dnssd_private_t *dnssd = (dnssd_private_t *) dnssd_public->dnssd_private;
    char features[22] = {0};
    const char *pw = "false", *sf = RAOP_SF;
    switch (dnssd_public->pin_pw) {
    case 1: pw = "true"; sf = "0x8c"; break;
    case 2: case 3: pw = "true"; sf = "0x84"; break;
    default: break;
    }
    snprintf(features, sizeof(features), "0x%X,0x%X", dnssd_public->features1, dnssd_public->features2);
    txt_t *t = &dnssd->raop_record; t->length = 0;
    return txt_add(t, "ch", RAOP_CH) || txt_add(t, "cn", RAOP_CN) || txt_add(t, "da", RAOP_DA) || txt_add(t, "et", RAOP_ET) ||
           txt_add(t, "vv", RAOP_VV) || txt_add(t, "ft", features) || txt_add(t, "am", GLOBAL_MODEL) || txt_add(t, "md", RAOP_MD) ||
           txt_add(t, "rhd", RAOP_RHD) || txt_add(t, "pw", pw) || txt_add(t, "sr", RAOP_SR) || txt_add(t, "ss", RAOP_SS) ||
           txt_add(t, "sv", RAOP_SV) || txt_add(t, "tp", RAOP_TP) || txt_add(t, "txtvers", RAOP_TXTVERS) || txt_add(t, "sf", sf) ||
           txt_add(t, "vs", RAOP_VS) || txt_add(t, "vn", RAOP_VN) || txt_add(t, "pk", dnssd_public->pk);
}

static int dnssd_build_airplay_txt(dnssd_t *dnssd_public) {
    dnssd_private_t *dnssd = (dnssd_private_t *) dnssd_public->dnssd_private;
    char device_id[3 * MAX_HWADDR_LEN], features[22] = {0};
    if (utils_hwaddr_airplay(device_id, sizeof(device_id), dnssd_public->hw_addr, dnssd_public->hw_addr_len) < 0) return -1;
    snprintf(features, sizeof(features), "0x%X,0x%X", dnssd_public->features1, dnssd_public->features2);
    txt_t *t = &dnssd->airplay_record; t->length = 0;
    return txt_add(t, "deviceid", device_id) || txt_add(t, "features", features) || txt_add(t, "pw", dnssd_public->pin_pw ? "true" : "false") ||
           txt_add(t, "flags", "0x4") || txt_add(t, "model", GLOBAL_MODEL) || txt_add(t, "pk", dnssd_public->pk) ||
           txt_add(t, "pi", AIRPLAY_PI) || txt_add(t, "srcvers", AIRPLAY_SRCVERS) || txt_add(t, "vv", AIRPLAY_VV);
}

void *dnssd_private_init(dnssd_t *dnssd_public, int *error) {
    if (error) *error = DNSSD_ERROR_NOERROR;
    dnssd_private_t *dnssd = (dnssd_private_t *) calloc(1, sizeof(dnssd_private_t));
    if (!dnssd) { if (error) *error = DNSSD_ERROR_OUTOFMEM; return NULL; }
    char hwaddr[2 * MAX_HWADDR_LEN + 1];
    if (utils_hwaddr_raop(hwaddr, sizeof(hwaddr), dnssd_public->hw_addr, dnssd_public->hw_addr_len) < 0) { free(dnssd); if (error) *error = DNSSD_ERROR_HWADDRLEN; return NULL; }
    snprintf(dnssd->raop_name, sizeof dnssd->raop_name, "%s@%s", hwaddr, dnssd_public->name);
    snprintf(dnssd->airplay_name, sizeof dnssd->airplay_name, "%s", dnssd_public->name);
    return (void *) dnssd;
}
void dnssd_private_unregister(void *p) { dnssd_private_t *d = p; if (d) { d->raop_registered = d->airplay_registered = 0; } }
void dnssd_private_destroy(void *p) { free(p); }

int dnssd_register_raop(dnssd_t *dnssd_public, unsigned short port) {
    dnssd_private_t *dnssd = (dnssd_private_t *) dnssd_public->dnssd_private;
    if (dnssd_build_raop_txt(dnssd_public)) return -1;
    dnssd->raop_port = port; dnssd->raop_registered = 1;
    if (dnssd_animotion_report) dnssd_animotion_report("raop", dnssd->raop_record.bytes, dnssd->raop_record.length, port);
    return 0;
}
int dnssd_register_airplay(dnssd_t *dnssd_public, unsigned short port) {
    dnssd_private_t *dnssd = (dnssd_private_t *) dnssd_public->dnssd_private;
    if (dnssd_build_airplay_txt(dnssd_public)) return -1;
    dnssd->airplay_port = port; dnssd->airplay_registered = 1;
    if (dnssd_animotion_report) dnssd_animotion_report("airplay", dnssd->airplay_record.bytes, dnssd->airplay_record.length, port);
    return 0;
}
const char *dnssd_get_raop_txt(dnssd_t *dnssd_public, int *length) {
    dnssd_private_t *dnssd = (dnssd_private_t *) dnssd_public->dnssd_private;
    *length = dnssd->raop_record.length; return (const char *) dnssd->raop_record.bytes;
}
const char *dnssd_get_airplay_txt(dnssd_t *dnssd_public, int *length) {
    dnssd_private_t *dnssd = (dnssd_private_t *) dnssd_public->dnssd_private;
    *length = dnssd->airplay_record.length; return (const char *) dnssd->airplay_record.bytes;
}
void dnssd_unregister_raop(dnssd_t *dnssd_public) { ((dnssd_private_t *) dnssd_public->dnssd_private)->raop_registered = 0; }
void dnssd_unregister_airplay(dnssd_t *dnssd_public) { ((dnssd_private_t *) dnssd_public->dnssd_private)->airplay_registered = 0; }
int dnssd_get_service_fd(dnssd_t *dnssd_public, int service) { (void) dnssd_public; (void) service; return -1; }
int dnssd_process_service(dnssd_t *dnssd_public, int service) { (void) dnssd_public; (void) service; return 0; }
void dnssd_error_text(int *dnssd_error, const char *appname) { (void) appname; fprintf(stderr, "dnssd (animotion): error %d\n", dnssd_error ? *dnssd_error : 0); }
