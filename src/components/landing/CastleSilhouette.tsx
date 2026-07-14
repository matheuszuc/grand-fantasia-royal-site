import styles from '../../pages/LandingPage.module.css'

export default function CastleSilhouette() {
  return (
    <svg className={styles.castleSilhouette} viewBox="0 0 1440 260" aria-hidden="true" focusable="false">
      <path
        className={styles.castleGlow}
        d="M0 224h164v-44h46v-38h38v38h58v-76h48v-56h58v56h44v76h70v-50h42v-42h36v42h58v94h108v-70h52v-46h42v46h54v70h94v-92h48v-62h62v62h48v92h118v-52h44v-38h38v38h56v52h74v36H0z"
      />
      <path
        d="M0 236h160v-52h42v-42h42v42h58v-82h48V42h60v60h46v82h66v-56h42V82h42v46h58v108h102v-78h52v-54h46v54h56v78h90V132h48V62h68v70h50v104h112v-58h44v-44h42v44h58v58h76v24H0z"
      />
      <path
        className={styles.castleLine}
        d="M0 236h160v-52h42v-42h42v42h58v-82h48V42h60v60h46v82h66v-56h42V82h42v46h58v108h102v-78h52v-54h46v54h56v78h90V132h48V62h68v70h50v104h112v-58h44v-44h42v44h58v58h76"
      />
    </svg>
  )
}
