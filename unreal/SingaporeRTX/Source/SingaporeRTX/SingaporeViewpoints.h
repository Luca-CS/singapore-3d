#pragma once

#include "CoreMinimal.h"

/**
 * Points de vue (SPEC §3). Hauteurs en mètres au-dessus de l'ellipsoïde WGS84
 * (le géoïde est à environ +8 m à Singapour). Cap en degrés depuis le nord, sens horaire.
 */
struct FSingaporeViewpoint
{
	const TCHAR* Name;
	double Longitude;
	double Latitude;
	double Height;
	double HeadingDeg;
	double PitchDeg;
};

namespace SingaporeViewpoints
{
	/**
	 * Spawn : au-dessus de l'eau de Marina Bay à 250 m, face à Marina Bay Sands (1.2834, 103.8607).
	 * Attention : le centre de la géoréférence (1.2840, 103.8510) est Raffles Place, entouré de tours de 280 m.
	 */
	inline constexpr FSingaporeViewpoint Spawn{TEXT("Marina Bay"), 103.8565, 1.2855, 258.0, 117.0, -14.0};

	/** Téléportations 1 à 9. Points de départ au-dessus de l'eau ou d'espaces dégagés. */
	inline constexpr FSingaporeViewpoint Teleports[9] = {
		{TEXT("Marina Bay Sands"),       103.8560, 1.2880, 200.0, 134.0, -12.0},
		{TEXT("Gardens by the Bay"),     103.8668, 1.2790, 110.0, 315.0, -12.0}, // Supertree Grove et dômes, MBS derrière
		{TEXT("Merlion"),                103.8560, 1.2850,  60.0, 320.0,  -5.0},
		{TEXT("Orchard Road"),           103.8380, 1.3010, 150.0, 296.0, -10.0},
		{TEXT("Chinatown"),              103.8470, 1.2810, 120.0, 304.0, -12.0},
		{TEXT("Clarke Quay"),            103.8500, 1.2885, 100.0, 301.0, -12.0},
		{TEXT("Jewel Changi"),           103.9870, 1.3570, 150.0,  41.0, -15.0},
		{TEXT("Sentosa"),                103.8230, 1.2650, 300.0, 190.0, -15.0},
		{TEXT("Bukit Timah"),            103.7763, 1.3546, 215.0, 135.0,  -5.0},
	};
}
